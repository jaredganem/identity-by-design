// supabase/functions/stripe-webhook/index.ts
// =====================================================================================
// STRIPE WEBHOOK: STUB. NOT CONFIGURED. Returns 501 {error:"not_configured"} for everything.
// No Stripe secret exists and none is read here.
// =====================================================================================
//
// FUTURE DESIGN (TODO(stripe)):
//
// 1. Signature
//    - verify_jwt = false (Stripe cannot send a Supabase JWT); the Stripe signature IS the auth.
//    - Read the RAW body (req.text()) and the `Stripe-Signature` header.
//    - Verify with STRIPE_WEBHOOK_SECRET (stripe.webhooks.constructEventAsync, Web Crypto provider).
//    - Missing or invalid signature -> 400. Never trust an unsigned payload.
//
// 2. Idempotency
//    - Table public.stripe_events (event_id text primary key, type text, received_at timestamptz).
//    - INSERT the event id first; on conflict return 200 at once (Stripe retries deliveries).
//    - Service role only; RLS on with no client policies.
//
// 3. Events handled
//    - checkout.session.completed            -> link stripe_customer_id + stripe_subscription_id
//                                               to the user (client_reference_id = auth user id).
//    - customer.subscription.created/updated -> upsert plan, status, current_period_end,
//                                               cancel_at_period_end.
//    - customer.subscription.deleted         -> status = 'canceled'.
//    - invoice.paid                          -> status = 'active', refresh current_period_end.
//    - invoice.payment_failed                -> status = 'past_due' (7 day grace is applied in
//                                               the database by get_my_entitlement).
//    - charge.refunded                       -> status = 'canceled' (policy to be confirmed).
//    - Anything else                         -> 200, ignored.
//
// 4. Writes
//    - Upsert public.subscriptions with the SERVICE ROLE client (no client role can write it),
//      keyed on user_id, source = 'stripe'.
//    - Map Stripe price ids to plan ('monthly' | 'annual' | 'founders') from server-side config.
//
// 5. Responses
//    - 200 fast after the write; 400 on a bad signature; 500 only when a retry is wanted.
// =====================================================================================

const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, stripe-signature",
};

Deno.serve((_req: Request) => {
  return new Response(JSON.stringify({ error: "not_configured" }), { status: 501, headers });
});
