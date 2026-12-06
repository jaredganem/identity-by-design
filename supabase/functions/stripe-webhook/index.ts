// supabase/functions/stripe-webhook/index.ts
// Stripe webhook endpoint. verify_jwt = false: Stripe cannot send a user token, the Stripe
// signature is the auth (checked in handler.ts against the raw body).
// Secrets read: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (plus the optional price ids and
// STRIPE_ALLOW_LIVE through _shared/stripe.ts). Nothing is hardcoded.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getStripe, Stripe, StripeConfigError, type SubscriptionRowPatch } from "../_shared/stripe.ts";
import { handleStripeWebhook, type SubRow, type WebhookDb } from "./handler.ts";

const headers = { "Content-Type": "application/json" };
const COLUMNS = "user_id, plan, status, stripe_customer_id, stripe_subscription_id, source";

// deno-lint-ignore no-explicit-any
function serviceDb(admin: any): WebhookDb {
  const one = async (column: string, value: string): Promise<SubRow | null> => {
    const { data, error } = await admin.from("subscriptions").select(COLUMNS).eq(column, value).maybeSingle();
    if (error) throw new Error(`subscriptions read failed: ${error.message}`);
    return data ?? null;
  };
  return {
    async claimEvent(eventId, type) {
      const { error } = await admin.from("stripe_events").insert({ event_id: eventId, type });
      if (!error) return true;
      if (error.code === "23505") return false; // already processed
      throw new Error(`stripe_events insert failed: ${error.message}`);
    },
    async releaseEvent(eventId) {
      const { error } = await admin.from("stripe_events").delete().eq("event_id", eventId);
      if (error) throw new Error(`stripe_events delete failed: ${error.message}`);
    },
    getByUser: (userId) => one("user_id", userId),
    getByCustomer: (customerId) => one("stripe_customer_id", customerId),
    getBySubscription: (subscriptionId) => one("stripe_subscription_id", subscriptionId),
    async saveForUser(userId, patch: Partial<SubscriptionRowPatch>) {
      const { data, error } = await admin.from("subscriptions").update(patch).eq("user_id", userId).select("user_id");
      if (error) throw new Error(`subscriptions update failed: ${error.message}`);
      if (data && data.length > 0) return true;
      const { error: insErr } = await admin.from("subscriptions").insert({
        plan: "free",
        status: "none",
        source: "stripe",
        ...patch,
        user_id: userId,
      });
      if (!insErr) return true;
      if (insErr.code === "23503") return false; // no such user (deleted account)
      throw new Error(`subscriptions insert failed: ${insErr.message}`);
    },
    async updateBySubscription(subscriptionId, patch) {
      const { error } = await admin.from("subscriptions").update(patch).eq("stripe_subscription_id", subscriptionId);
      if (error) throw new Error(`subscriptions update failed: ${error.message}`);
    },
  };
}

Deno.serve(async (req: Request) => {
  const webhookSecret = (Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "").trim();
  let stripe;
  try {
    stripe = getStripe();
  } catch (err) {
    if (err instanceof StripeConfigError) {
      return new Response(JSON.stringify({ error: err.code }), { status: 503, headers });
    }
    throw err;
  }
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!webhookSecret || !serviceKey) {
    return new Response(JSON.stringify({ error: "not_configured" }), { status: 503, headers });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return handleStripeWebhook(req, {
    stripe,
    webhookSecret,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
    db: serviceDb(admin),
  });
});
