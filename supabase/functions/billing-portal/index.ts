// supabase/functions/billing-portal/index.ts
// Opens the Stripe billing portal for the SIGNED-IN caller's own Stripe customer.
import { corsHeaders, json, requireUser } from "../_shared/auth.ts";
import { allowedOrigin, getStripe, StripeConfigError } from "../_shared/stripe.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const caller = await requireUser(req, { minTier: "free" });
  if (caller instanceof Response) return caller;

  let stripe;
  try {
    stripe = getStripe();
  } catch (err) {
    if (err instanceof StripeConfigError) return json({ error: err.code }, 503);
    throw err;
  }

  try {
    // Read with the caller's own token: RLS only ever returns the caller's row.
    const { data: row, error } = await caller.client
      .from("subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", caller.user.id)
      .maybeSingle();
    if (error) throw new Error(`subscription lookup failed: ${error.message}`);
    if (!row?.stripe_customer_id) return json({ error: "no_billing_account" }, 404);

    const session = await stripe.billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      return_url: `${allowedOrigin(req)}/account`,
    });
    return json({ url: session.url });
  } catch (err) {
    console.error("billing-portal failed", err);
    return json({ error: "server_error" }, 500);
  }
});
