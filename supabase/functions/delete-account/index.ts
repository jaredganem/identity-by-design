// supabase/functions/delete-account/index.ts
// Deletes the CALLER's own account and data. Nothing else.
// - Requires a valid user JWT, verified with the Auth server (same approach as _shared/auth.ts).
// - SUPABASE_SERVICE_ROLE_KEY is used only here, on the server. It never reaches the client.
// - The user id always comes from the verified token. The request body is ignored.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/auth.ts";
import { cancelSubscriptionNow, getStripe } from "../_shared/stripe.ts";

const BUCKET = "recordings";
const PAGE = 100;
const BLOCKING_STATUSES = new Set(["active", "trialing", "past_due"]);

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Every object path under `<prefix>/` in the recordings bucket (paginated, recursive). */
async function listAllObjects(admin: Admin, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  const folders: string[] = [prefix];
  while (folders.length > 0) {
    const folder = folders.pop()!;
    let offset = 0;
    for (;;) {
      const { data, error } = await admin.storage.from(BUCKET).list(folder, {
        limit: PAGE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw new Error(`storage list failed: ${error.message}`);
      const entries = data ?? [];
      for (const entry of entries) {
        const full = `${folder}/${entry.name}`;
        // A folder placeholder has no id; a file does.
        if (entry.id === null || entry.id === undefined) folders.push(full);
        else paths.push(full);
      }
      if (entries.length < PAGE) break;
      offset += PAGE;
    }
  }
  return paths;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json({ error: "Sign in required" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) {
    console.error("delete-account: service role key missing");
    return json({ error: "server_error" }, 500);
  }

  // Validate the JWT with the Auth server (signature + expiry + user exists).
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Sign in required" }, 401);
  const uid = userData.user.id;

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // Cancel-before-delete: a paying subscriber is canceled in Stripe FIRST. If Stripe is not
    // configured, is live-blocked, or the cancel fails, nothing is deleted (409).
    // Founders one-time buyers have no subscription and delete normally.
    const { data: sub, error: subErr } = await admin
      .from("subscriptions")
      .select("status, stripe_subscription_id")
      .eq("user_id", uid)
      .maybeSingle();
    if (subErr) throw new Error(`subscription lookup failed: ${subErr.message}`);
    if (sub?.stripe_subscription_id && BLOCKING_STATUSES.has(sub.status)) {
      try {
        await cancelSubscriptionNow(getStripe(), sub.stripe_subscription_id);
      } catch (err) {
        console.error("delete-account: subscription cancel failed", err instanceof Error ? err.message : err);
        return json({ error: "active_subscription" }, 409);
      }
      // Keep the row truthful in case a later step fails (the webhook does the same).
      await admin.from("subscriptions").update({ status: "canceled" }).eq("user_id", uid);
    }

    // 1. Storage: everything under `<uid>/` in the recordings bucket.
    const paths = await listAllObjects(admin, uid);
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + PAGE));
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    }

    // 2. Rows: user_recordings, user_tiers, profiles, user_entitlements, promo_redemptions,
    //    promo_attempts, subscriptions, ai_usage, and leads matching the caller's email.
    //    One database function, one transaction, scoped to this uid.
    const { error: dataErr } = await admin.rpc("delete_user_data", { p_uid: uid });
    if (dataErr) throw new Error(`data delete failed: ${dataErr.message}`);

    // 3. The auth user itself.
    const { error: delErr } = await admin.auth.admin.deleteUser(uid);
    if (delErr) throw new Error(`auth delete failed: ${delErr.message}`);

    return json({ ok: true });
  } catch (err) {
    console.error("delete-account failed", err);
    return json({ error: "server_error" }, 500);
  }
});
