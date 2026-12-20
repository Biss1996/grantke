// Supabase Edge Function: mpesa-stk-push
// Initiates a HashPay STK Push. It does NOT mark a payment as paid.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeKenyanPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `254${digits.slice(1)}`;
  else if (digits.startsWith("7") || digits.startsWith("1")) digits = `254${digits}`;
  return /^254[17]\d{8}$/.test(digits) ? digits : null;
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing Supabase secret: ${name}`);
  return value;
}

// This is a compatibility gate for the Android app's current publishable-key
// headers. It is NOT user authentication; use Supabase Auth/JWT before production.
function hasAppKey(req: Request): boolean {
  const expected = Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!expected) return false;
  return req.headers.get("apikey") === expected;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, message: "Method not allowed" }, 405);
  if (!hasAppKey(req)) return json({ success: false, message: "Unauthorized app request" }, 401);

  try {
    const body = await req.json();
    const phoneNumber = normalizeKenyanPhone(body.phoneNumber ?? body.msisdn);
    const amount = Number(body.amount);
    const loanAmount = Number(body.loanAmount ?? 0);
    const applicantName = String(body.applicantName ?? "").trim();
    const nationalId = String(body.nationalId ?? "").trim();
    const feeType = String(body.paymentType ?? body.feeType ?? "application_fee").trim();
    const grantId = String(body.grantId ?? "").trim();
    const allowedFeeTypes = new Set(["activation_fee", "pochi_savings"]);
    if (!allowedFeeTypes.has(feeType)) {
      return json({ success: false, message: "Unsupported payment type." }, 400);
    }
    if (!grantId || grantId.length > 80) {
      return json({ success: false, message: "A valid programme reference is required." }, 400);
    }

    if (!phoneNumber) return json({ success: false, message: "Enter a valid Kenyan mobile number (07, 01, 2547 or 2541)." }, 400);
    if (!Number.isFinite(amount) || amount < 1 || !Number.isInteger(amount)) {
      return json({ success: false, message: "Amount must be a whole KES amount greater than zero." }, 400);
    }
    if (!applicantName || !feeType) return json({ success: false, message: "Applicant name and fee type are required." }, 400);

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const apiKey = requiredEnv("HASHPAY_API_KEY");
    const accountId = requiredEnv("HASHPAY_ACCOUNT_ID");

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const reference = `NYOTA_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const insert = await supabase.from("payments").insert({
      reference,
      phone_number: phoneNumber,
      amount_kes: amount,
      loan_amount_kes: Number.isFinite(loanAmount) ? loanAmount : 0,
      applicant_name: applicantName,
      national_id: nationalId || null,
      fee_type: feeType,
      payment_type: feeType,
      grant_id: grantId,
      status: "initiating",
    }).select("id, reference").single();

    if (insert.error) {
      console.error("Payment record insert failed:", insert.error.message);
      return json({ success: false, message: "Could not create payment record." }, 500);
    }

    const hashpayResponse = await fetch("https://api.hashback.co.ke/initiatestk", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        account_id: accountId,
        amount: String(amount),
        msisdn: phoneNumber,
        reference: encodeURIComponent(reference),
      }),
      signal: AbortSignal.timeout(25000),
    });

    const raw = await hashpayResponse.text();
    let result: Record<string, unknown>;
    try {
      result = JSON.parse(raw);
    } catch {
      console.error("HashPay returned non-JSON:", raw.slice(0, 500));
      await supabase.from("payments").update({ status: "initiation_failed", failure_reason: "Invalid response from payment provider" }).eq("id", insert.data.id);
      return json({ success: false, message: "Invalid response from payment provider." }, 502);
    }

    const checkoutId = String(result.checkout_id ?? result.CheckoutRequestID ?? "").trim();
    const responseCode = String(result.ResponseCode ?? "");
    const accepted = hashpayResponse.ok && result.success === true && responseCode === "0" && checkoutId.length > 0;

    if (!accepted) {
      const message = String(result.message ?? result.ResponseDescription ?? "HashPay rejected the STK request.");
      await supabase.from("payments").update({
        status: "initiation_failed",
        provider_response: result,
        failure_reason: message,
      }).eq("id", insert.data.id);
      return json({ success: false, message, providerResponse: result }, 502);
    }

    const update = await supabase.from("payments").update({
      checkout_id: checkoutId,
      status: "pending",
      provider_response: result,
    }).eq("id", insert.data.id);

    if (update.error) {
      console.error("Could not save checkout id:", update.error.message);
      return json({ success: false, message: "STK prompt was accepted, but saving its reference failed. Contact support before retrying.", checkout_id: checkoutId, reference }, 500);
    }

    // Response names support the current PaymentManager and HashPay naming.
    return json({
      success: true,
      message: result.CustomerMessage ?? result.message ?? "STK push initiated. Complete the prompt on your phone.",
      checkout_id: checkoutId,
      checkoutRequestId: checkoutId,
      CheckoutRequestID: checkoutId,
      MerchantRequestID: result.MerchantRequestID ?? null,
      ResponseCode: responseCode,
      ResponseDescription: result.ResponseDescription ?? "Request accepted for processing",
      status: "pending",
      reference,
    });
  } catch (error) {
    console.error("STK function error:", error);
    const message = error instanceof Error ? error.message : "Unexpected server error";
    return json({ success: false, message: "Unable to initiate payment. Please try again." }, 500);
  }
});
