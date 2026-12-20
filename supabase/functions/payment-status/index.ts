
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

function parseProviderBody(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Handled below.
  }

  return { raw: raw.slice(0, 1500) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return reply({ success: false, error: "POST required" }, 405);
  }

  try {
    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const adminKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SUPABASE_SECRET_KEY");

    if (!adminKey) {
      throw new Error("Missing server-side Supabase administrative key.");
    }

    // Require the signed-in user's session.
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!jwt) {
      return reply({
        success: false,
        error: "A signed-in Supabase session is required.",
      }, 401);
    }

    const admin = createClient(supabaseUrl, adminKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } =
      await admin.auth.getUser(jwt);

    if (authError || !authData.user) {
      return reply({
        success: false,
        error: "Invalid or expired user session.",
      }, 401);
    }

    const body = await req.json();

    const checkoutId = String(
      body.checkoutRequestId ??
      body.checkout_id ??
      body.checkoutid ??
      "",
    ).trim();

    if (!checkoutId) {
      return reply({
        success: false,
        status: "pending",
        error: "checkoutRequestId is required.",
      }, 400);
    }

    // Only find transactions belonging to the signed-in user.
    const { data: tx, error: lookupError } = await admin
      .from("nyota_payment_transactions")
      .select("id, user_id, checkout_id, status, provider_status_response, client_reference")
      .eq("user_id", authData.user.id)
      .eq("checkout_id", checkoutId)
      .maybeSingle();

    if (lookupError) {
      console.error("NYOTA payment lookup failed:", lookupError.message);
      throw new Error("Could not look up the NYOTA payment.");
    }

    if (!tx) {
      return reply({
        success: false,
        status: "pending",
        error: "No matching NYOTA payment transaction found.",
      }, 404);
    }

    // Never downgrade a completed payment.
    if (tx.status === "completed") {
      return reply({
        success: true,
        status: "completed",
        transactionId: tx.id,
        checkoutRequestId: tx.checkout_id,
        reference: tx.client_reference,
        message: "Payment completed successfully.",
      });
    }

    const previousResponse =
      (tx.provider_status_response ?? {}) as Record<string, unknown>;

    const previousCode = String(
      previousResponse.ResultCode ??
      previousResponse.resultCode ??
      "",
    ).trim();

    // A timeout (1037) can be checked again.
    if (tx.status === "failed" && previousCode !== "1037") {
      return reply({
        success: true,
        status: "failed",
        transactionId: tx.id,
        checkoutRequestId: tx.checkout_id,
        reference: tx.client_reference,
        message: "Payment was previously confirmed as failed.",
      });
    }

    const apiKey = requiredEnv("HASHPAY_API_KEY");
    const accountId = requiredEnv("HASHPAY_ACCOUNT_ID");

    let providerResponse: Response;

    try {
      providerResponse = await fetch(
        "https://api.hashback.co.ke/transactionstatus",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            api_key: apiKey,
            account_id: accountId,
            checkoutid: checkoutId,
          }),
          signal: AbortSignal.timeout(20000),
        },
      );
    } catch (error) {
      console.error("HashPay status network error:", error);

      return reply({
        success: false,
        status: "pending",
        transactionId: tx.id,
        error: "HashPay is temporarily unreachable. Please retry.",
      }, 503);
    }

    const raw = await providerResponse.text();
    const provider = parseProviderBody(raw);

    if (!providerResponse.ok) {
      console.error("HashPay status HTTP error:", providerResponse.status);

      return reply({
        success: false,
        status: "pending",
        transactionId: tx.id,
        error: "HashPay status service is temporarily unavailable.",
      }, 502);
    }

    // ResultCode is the final transaction result.
    // ResponseCode alone must not be treated as payment success.
    const rawResultCode =
      provider.ResultCode ?? provider.resultCode;

    const resultCode = rawResultCode == null
      ? ""
      : String(rawResultCode).trim();

    const description = String(
      provider.ResultDesc ??
      provider.resultDesc ??
      provider.ResponseDescription ??
      "",
    );

    let finalStatus: "completed" | "failed" | "pending" = "pending";

    if (/^-?\d+$/.test(resultCode)) {
      if (Number(resultCode) === 0) {
        finalStatus = "completed";
      } else if (resultCode === "1037") {
        finalStatus = "pending";
      } else {
        finalStatus = "failed";
      }
    }

    const { error: updateError } = await admin
      .from("nyota_payment_transactions")
      .update({
        status: finalStatus,
        provider_status_response: provider,
        failure_reason: finalStatus === "failed"
          ? description || `HashPay returned ResultCode ${resultCode}.`
          : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", tx.id)
      .eq("user_id", authData.user.id);

    if (updateError) {
      console.error("NYOTA payment status update failed:", updateError.message);

      return reply({
        success: false,
        status: "pending",
        transactionId: tx.id,
        error: "Could not save the verified payment result.",
      }, 500);
    }

    const receipt = provider.MpesaReceiptNumber ??
      provider.mpesaReceiptNumber ??
      provider.receipt_number ??
      null;

    return reply({
      success: true,
      status: finalStatus,
      transactionId: tx.id,
      checkoutRequestId: checkoutId,
      reference: tx.client_reference,
      receiptNumber: receipt,
      providerResultCode: resultCode || null,
      providerDescription: description,
      message: finalStatus === "completed"
        ? "Payment completed successfully."
        : finalStatus === "failed"
          ? "Payment failed."
          : resultCode === "1037"
            ? "Payment is awaiting verification. Please check again."
            : "HashPay has not supplied a final transaction result yet.",
    });
  } catch (error) {
    console.error("NYOTA payment-status error:", error);

    return reply({
      success: false,
      status: "pending",
      error: error instanceof Error
        ? error.message
        : "Unexpected payment status error.",
    }, 500);
  }
});
