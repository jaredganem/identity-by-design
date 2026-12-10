// supabase/functions/create-checkout/handler.ts
// Creates a Stripe Checkout session for the SIGNED-IN caller. The user id always comes
// from the verified token; the body only carries the plan.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requireUser } from "../_shared/auth.ts";
import { allowedOrigin, getStripe, isPlan, resolvePriceId, StripeConfigError } from "../_shared/stripe.ts";
import { CHECKOUT_ENABLED } from "../_shared/checkoutSwitch.ts";

/** Injected so a test can prove nothing past the switch is reached. */
export interface CheckoutDeps {
  enabled: boolean;
  requireUser: typeof requireUser;
  getStripe: typeof getStripe;
}
export const defaultDeps: CheckoutDeps = { enabled: CHECKOUT_ENABLED, requireUser, getStripe };

const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);

export async function handleCreateCheckout(req: Request, deps: CheckoutDeps = defaultDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // THE checkout switch: refuse before the caller is looked up and before any Stripe call.
  if (!deps.enabled) return json({ error: "checkout_disabled" }, 503);

  const caller = await deps.requireUser(req, { minTier: "free" });
  if (caller instanceof Response) return caller;
  const uid = caller.user.id;

  let stripe;
  try {
    stripe = deps.getStripe();
  } catch (err) {
    if (err instanceof StripeConfigError) return json({ error: err.code }, 503);
    throw err;
  }

  const body = await req.json().catch(() => null);
  const plan = (body as { plan?: unknown } | null)?.plan;
  if (!isPlan(plan)) return json({ error: "invalid_plan" }, 400);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) {
    console.error("create-checkout: service role key missing");
    return json({ error: "server_error" }, 500);
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: row, error: rowErr } = await admin
      .from("subscriptions")
      .select("plan, status, stripe_customer_id, stripe_subscription_id")
      .eq("user_id", uid)
      .maybeSingle();
    if (rowErr) throw new Error(`subscription lookup failed: ${rowErr.message}`);

    // Effective tier (purchase, promo and subscription combined in the database), plus a
    // belt-and-braces check on the Stripe row itself.
    const hasLiveStripeSub = !!row?.stripe_subscription_id && PAID_STATUSES.has(row.status);
    const isFounder = row?.plan === "founders" && row?.status === "active";
    if (caller.tier !== "free" || hasLiveStripeSub || isFounder) {
      return json({ error: "already_paid" }, 409);
    }

    let customerId: string | null = row?.stripe_customer_id ?? null;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: caller.user.email ?? undefined,
        metadata: { supabase_uid: uid },
      });
      customerId = customer.id;
      // Never clobber an existing row's plan/status: update it, or insert a neutral row.
      const { error: saveErr } = row
        ? await admin.from("subscriptions").update({ stripe_customer_id: customerId }).eq("user_id", uid)
        : await admin.from("subscriptions").insert({
          user_id: uid,
          plan: "free",
          status: "none",
          source: "stripe",
          stripe_customer_id: customerId,
        });
      if (saveErr) throw new Error(`customer save failed: ${saveErr.message}`);
    }

    const price = await resolvePriceId(stripe, plan);
    const origin = allowedOrigin(req);
    const metadata = { supabase_uid: uid, plan };
    const common = {
      customer: customerId,
      client_reference_id: uid,
      metadata,
      line_items: [{ price, quantity: 1 }],
      success_url: `${origin}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/account`,
    };
    const session = plan === "founders"
      ? await stripe.checkout.sessions.create({
        ...common,
        mode: "payment",
        payment_intent_data: { metadata },
      })
      : await stripe.checkout.sessions.create({
        ...common,
        mode: "subscription",
        subscription_data: { metadata },
      });
    if (!session.url) throw new Error("checkout session has no url");
    return json({ url: session.url });
  } catch (err) {
    console.error("create-checkout failed", err);
    return json({ error: "server_error" }, 500);
  }
}
