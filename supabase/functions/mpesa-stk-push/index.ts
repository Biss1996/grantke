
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
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);

  if (!value) {
    throw new Error(`Missing server configuration: ${name}`);
  }

  return value;
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;

  let digits = value.replace(/\D/g, "");

  if (digits.startsWith("0") && digits.length === 10) {
    digits = `254${digits.slice(1)}`;
  } else if (
    (digits.startsWith("7") || digits.startsWith("1")) &&
    digits.length === 9
  ) {
    digits = `254${digits}`;
  }

  return /^254[17]\d{8}$/.test(digits) ? digits : null;
}

function parseProviderBody(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Return a safe excerpt of the raw response below.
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

  let admin: ReturnType<typeof createClient> | null = null;
  let transactionId: string | null = null;
  let stage = "initialization";

  try {
    // --------------------------------------------------
    // 1. Supabase configuration
    // --------------------------------------------------

    stage = "supabase_configuration";
    console.log("NYOTA payment stage:", stage);

    const supabaseUrl = requiredEnv("SUPABASE_URL");

    const adminKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SUPABASE_SECRET_KEY");

    if (!adminKey) {
      throw new Error(
        "Missing server-side Supabase administrative key.",
      );
    }

    admin = createClient(supabaseUrl, adminKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // --------------------------------------------------
    // 2. Authenticate the signed-in user
    // --------------------------------------------------

    stage = "user_authentication";
    console.log("NYOTA payment stage:", stage);

    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!jwt) {
      return reply({
        success: false,
        error: "A signed-in Supabase session is required.",
      }, 401);
    }

    const { data: authData, error: authError } =
      await admin.auth.getUser(jwt);

    if (authError || !authData.user) {
      console.error("NYOTA authentication failed:", authError?.message);

      return reply({
        success: false,
        error: "Invalid or expired user session.",
      }, 401);
    }

    const userId = authData.user.id;

    // --------------------------------------------------
    // 3. Validate payment request
    // --------------------------------------------------

    stage = "request_validation";
    console.log("NYOTA payment stage:", stage);

    const body = await req.json();

    const phone = normalizePhone(body.phoneNumber ?? body.msisdn);
    const amount = Number(body.amount);
    const applicantName = String(body.applicantName ?? "").trim();
    const grantId = String(body.grantId ?? "").trim();

    const paymentType = String(
      body.paymentType ?? body.feeType ?? "",
    ).toLowerCase().trim();

    const applicationId = String(body.applicationId ?? "").trim();

    if (!phone) {
      return reply({
        success: false,
        error:
          "Enter a valid Kenyan mobile number (07, 01, 2547 or 2541).",
      }, 400);
    }

    if (
      !Number.isSafeInteger(amount) ||
      amount < 1 ||
      amount > 100000
    ) {
      return reply({
        success: false,
        error:
          "Amount must be a whole KES amount between 1 and 100000.",
      }, 400);
    }

    if (
      !["activation_fee", "pochi_savings"].includes(paymentType)
    ) {
      return reply({
        success: false,
        error: "Unsupported NYOTA payment type.",
      }, 400);
    }

    if (!applicantName || !grantId || grantId.length > 80) {
      return reply({
        success: false,
        error:
          "Applicant name and a valid grant reference are required.",
      }, 400);
    }

    if (!applicationId) {
      return reply({ success: false, error: "A saved application is required before payment." }, 400);
    }

    const { data: application, error: applicationError } = await admin
      .from("nyota_applications")
      .select("id, user_id, grant_id, applicant_name, phone_number")
      .eq("id", applicationId)
      .eq("user_id", userId)
      .maybeSingle();

    if (applicationError || !application || application.grant_id !== grantId) {
      return reply({ success: false, error: "The application could not be verified for this payment." }, 403);
    }

    const { data: previousPayments, error: previousPaymentsError } = await admin
      .from("nyota_payment_transactions")
      .select("payment_type, status")
      .eq("user_id", userId)
      .eq("application_id", applicationId)
      .eq("grant_id", grantId);

    if (previousPaymentsError) {
      throw new Error("Could not verify previous application payments.");
    }

    const activationAlreadyPaid = (previousPayments ?? []).some(
      (item) => item.payment_type === "activation_fee" && item.status === "completed",
    );
    const pochiAlreadyPaid = (previousPayments ?? []).some(
      (item) => item.payment_type === "pochi_savings" && item.status === "completed",
    );

    if (paymentType === "pochi_savings" && !activationAlreadyPaid) {
      return reply({ success: false, error: "Activation payment must be confirmed before the Pochi contribution." }, 409);
    }

    if (paymentType === "activation_fee" && activationAlreadyPaid) {
      return reply({ success: false, error: "Activation payment has already been confirmed." }, 409);
    }

    if (paymentType === "pochi_savings" && pochiAlreadyPaid) {
      return reply({ success: false, error: "Pochi contribution has already been confirmed." }, 409);
    }

    // --------------------------------------------------
    // 4. Load HashPay credentials
    // --------------------------------------------------

    stage = "hashpay_configuration";
    console.log("NYOTA payment stage:", stage);

    const apiKey = requiredEnv("HASHPAY_API_KEY");
    const accountId = requiredEnv("HASHPAY_ACCOUNT_ID");

    // Do not log either credential.

    const reference = `NYOTA_${crypto.randomUUID()
      .replaceAll("-", "")
      .slice(0, 20)}`;

    // --------------------------------------------------
    // 5. Create transaction in Supabase
    // --------------------------------------------------

    stage = "database_insert";
    console.log("NYOTA payment stage:", stage);

    const { data: transaction, error: insertError } = await admin
      .from("nyota_payment_transactions")
      .insert({
        user_id: userId,
        application_id: applicationId,
        phone_number: phone,
        amount,
        payment_type: paymentType,
        grant_id: grantId,
        applicant_name: applicantName,
        client_reference: reference,
        status: "pending",
      })
      .select("id")
      .single();

    if (insertError || !transaction) {
      console.error("NYOTA payment insert failed:", {
        message: insertError?.message,
        code: insertError?.code,
        details: insertError?.details,
        hint: insertError?.hint,
      });

      throw new Error(
        "Could not create NYOTA payment transaction.",
      );
    }

    transactionId = transaction.id;

    console.log("NYOTA transaction created:", transactionId);

    // --------------------------------------------------
    // 6. Send STK Push request to HashPay
    // --------------------------------------------------

    stage = "hashpay_request";
    console.log("NYOTA payment stage:", stage);

    let providerResponse: Response;

    try {
      providerResponse = await fetch(
        "https://api.hashback.co.ke/initiatestk",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            api_key: apiKey,
            account_id: accountId,
            amount: String(amount),
            msisdn: phone,
            reference: encodeURIComponent(reference),
          }),
          signal: AbortSignal.timeout(25000),
        },
      );
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Network error";

      console.error("NYOTA HashPay network error:", reason);

      stage = "hashpay_network_error";

      const { error: updateError } = await admin
        .from("nyota_payment_transactions")
        .update({
          status: "unknown",
          failure_reason:
            "HashPay request outcome is unknown. Verify before retrying.",
          provider_response: {
            network_error: reason,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", transactionId)
        .eq("user_id", userId);

      if (updateError) {
        console.error(
          "Could not update transaction after network error:",
          updateError.message,
        );
      }

      return reply({
        success: false,
        status: "unknown",
        transactionId,
        error:
          "We could not confirm whether HashPay received the request. Check the transaction before retrying.",
      }, 502);
    }

    // --------------------------------------------------
    // 7. Read and interpret HashPay response
    // --------------------------------------------------

    stage = "hashpay_response";
    console.log("NYOTA payment stage:", stage);

    const raw = await providerResponse.text();
    const provider = parseProviderBody(raw);

    console.log("HashPay response received:", {
      httpStatus: providerResponse.status,
      responseCode: provider.ResponseCode ?? null,
      success: provider.success ?? null,
      hasCheckoutId: Boolean(
        provider.checkout_id ??
        provider.checkoutRequestId ??
        provider.CheckoutRequestID
      ),
    });

    const checkoutId = String(
      provider.checkout_id ??
      provider.checkoutRequestId ??
      provider.CheckoutRequestID ??
      "",
    ).trim();

    const responseCode = String(
      provider.ResponseCode ?? "",
    ).trim();

    const accepted =
      providerResponse.ok &&
      provider.success === true &&
      responseCode === "0" &&
      checkoutId.length > 0;

    // --------------------------------------------------
    // 8. Handle rejected HashPay request
    // --------------------------------------------------

    if (!accepted) {
      stage = "hashpay_rejected";

      const providerMessage = String(
        provider.message ??
        provider.ResponseDescription ??
        provider.error ??
        `HashPay returned HTTP ${providerResponse.status}.`,
      );

      console.error("NYOTA HashPay rejected request:", {
        httpStatus: providerResponse.status,
        responseCode,
        message: providerMessage,
      });

      const { error: updateError } = await admin
        .from("nyota_payment_transactions")
        .update({
          status: "failed",
          provider_response: {
            http_status: providerResponse.status,
            body: provider,
          },
          failure_reason: providerMessage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", transactionId)
        .eq("user_id", userId);

      if (updateError) {
        console.error(
          "Could not save rejected HashPay response:",
          updateError.message,
        );
      }

      return reply({
        success: false,
        status: "failed",
        transactionId,
        error: providerMessage,
      }, 502);
    }

    // --------------------------------------------------
    // 9. Save accepted checkout details
    // --------------------------------------------------

    stage = "database_update";
    console.log("NYOTA payment stage:", stage);

    const { error: updateError } = await admin
      .from("nyota_payment_transactions")
      .update({
        checkout_id: checkoutId,
        merchant_request_id:
          provider.MerchantRequestID ?? null,
        status: "initiated",
        provider_response: provider,
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", transactionId)
      .eq("user_id", userId);

    if (updateError) {
      console.error(
        "Could not save HashPay checkout ID:",
        updateError.message,
      );

      return reply({
        success: false,
        status: "unknown",
        transactionId,
        checkoutRequestId: checkoutId,
        error:
          "HashPay accepted the request, but its reference could not be saved. Do not retry yet.",
      }, 500);
    }

    // --------------------------------------------------
    // 10. Return successful STK initiation
    // --------------------------------------------------

    stage = "completed";
    console.log("NYOTA STK initiation completed:", transactionId);

    return reply({
      success: true,
      transactionId,
      checkout_id: checkoutId,
      checkoutRequestId: checkoutId,
      reference,
      ResponseCode: responseCode,
      MerchantRequestID:
        provider.MerchantRequestID ?? null,
      message: String(
        provider.CustomerMessage ??
        provider.message ??
        "M-Pesa prompt sent. Complete it on your phone.",
      ),
    }, 200);

  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : String(error);

    console.error("NYOTA PAYMENT FAILURE:", {
      stage,
      transactionId,
      message: errorMessage,
      stack: error instanceof Error ? error.stack : null,
    });

    return reply({
      success: false,
      stage,
      transactionId,
      error: errorMessage,
    }, 500);
  }
});
