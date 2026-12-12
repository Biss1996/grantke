# NYOTA GRANTS Ke — React + Supabase + HashPay

This project follows the supplied NYOTA GRANTS Ke six-screen visual reference: green/gold Kenyan identity, logo, landing page, registration, login, application steps, payment and payment status.

## Run locally
1. Install Node.js 20.19+ or 22.12+.
2. Extract the ZIP and open a terminal in `nyota-grants-ke`.
3. Run `npm install`.
4. Copy `.env.example` to `.env` (`cp .env.example .env` on Linux/macOS; `Copy-Item .env.example .env` in PowerShell).
5. Add the Supabase anon/publishable key after `VITE_SUPABASE_ANON_KEY=`. The project URL is prefilled for `unovhadzmoytgzzrvzfa`.
6. Run `npm run dev` and open `http://localhost:5173`.

Without the key, the site runs in demo mode and payment/account actions are disabled.

## Supabase and HashPay setup

The project includes the two Edge Functions:
- `mpesa-stk-push`: creates a payment record, sends the STK push and saves the checkout ID.
- `payment-status`: checks the checkout ID with HashPay and updates the payment record to `completed`, `failed` or leaves it `pending`.

### 1. Database
The original `payments` table migration is retained in the companion backend archive you supplied. If it has not already been run, run `supabase/migrations/20261202000100_create_payments.sql` from that archive first. Then run the additive migration included here:
`supabase/migrations/20261211000100_add_grant_payment_metadata.sql`

This migration only adds `grant_id` and `payment_type`; it does not drop or replace existing tables.

### 2. Edge Function secrets
In Supabase Dashboard → Project Settings / Edge Functions → Secrets, configure:
- `HASHPAY_API_KEY` — HashPay API key
- `HASHPAY_ACCOUNT_ID` — HashPay account ID
- `SUPABASE_SERVICE_ROLE_KEY` — project service-role key (server only)
- `SUPABASE_PUBLISHABLE_KEY` — same public/publishable key used in the frontend
- `SUPABASE_URL` — `https://unovhadzmoytgzzrvzfa.supabase.co` if not already injected by Supabase

Never put HashPay credentials or the service-role key in `.env` or frontend code.

### 3. Deploy functions
Run from this project folder (the folder containing `supabase/`):
```bash
npx supabase login
npx supabase link --project-ref unovhadzmoytgzzrvzfa
npx supabase functions deploy mpesa-stk-push --no-verify-jwt
npx supabase functions deploy payment-status --no-verify-jwt
```

### 4. Payment confirmation behaviour
- A successful STK initiation means only that the prompt was accepted. It is not proof of payment.
- After the STK request is accepted, the page polls `payment-status` every 4 seconds for up to 2 minutes.
- HashPay `ResultCode = "0"` is treated as successful; a non-empty non-zero result code is treated as failed; no result code remains pending.
- The applicant can request another status check manually. A payment is never shown as successful merely because the STK prompt was sent.
- Do not make another payment while the first reference is still pending.

## Before live payments
1. Replace sample programme fees in `src/config/grants.js` with the exact approved amounts.
2. Confirm the HashPay API endpoint and response fields with HashPay for your merchant account. The Edge Function currently uses the endpoint and response contract in your supplied HashPay function archive (`/initiatestkLIVE` and `/transactionstatus`).
3. Run a real low-value test on a phone and verify the completed and failed flows against your HashPay account.
4. Add authenticated applicant ownership and server-side rate limiting before public launch. The current payment Edge Functions use a publishable-key compatibility check, which is not user authentication. Do not expose sensitive applicant records through client-side queries.
5. Add your verified support email/phone and publish your service, refund, privacy and contribution terms.

## Important Pochi disclosure
The two payment types use the same HashPay merchant account. This does not transfer a contribution into the applicant's personal Pochi la Biashara wallet. The UI explicitly discloses that distinction. Do not describe this as personal-wallet savings unless a real transfer or safeguarded savings arrangement is implemented and verified.

## Build and deploy to Vercel
```bash
npm run build
```
Set these Vercel environment variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Vercel build command: `npm run build`; output directory: `dist`.

## Current implementation boundaries
Account registration/login uses Supabase Auth. The application wizard collects information in the browser and leads into the payment review flow. This starter does not yet persist submitted applications or provide a cross-device application/payment history dashboard because the existing production application schema was not supplied. The dashboard labels this limitation rather than inventing application records.
# grantke
