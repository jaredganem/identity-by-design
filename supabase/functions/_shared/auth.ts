// supabase/functions/_shared/auth.ts
// Shared guard for paid / AI edge functions.
// - Verifies the caller's Supabase JWT (rejects anon key / missing / forged tokens).
// - Reads the caller's EFFECTIVE tier from the database (get_my_entitlement RPC,
//   evaluated with the caller's own JWT so RLS + auth.uid() apply).
// - In launch mode (app_config.enforce_tiers = false) any signed-in user passes;
//   when Jared flips enforce_tiers = true, the minimum tier is enforced.
import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

export type Tier = "free" | "tier1" | "tier2";
const RANK: Record<Tier, number> = { free: 0, tier1: 1, tier2: 2 };

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export interface AuthedCaller {
  user: User;
  tier: Tier;
  enforced: boolean;
  client: SupabaseClient; // acts AS the user (RLS applies)
}

/** Returns the caller, or a ready-to-send error Response (401/403/500). */
export async function requireUser(req: Request, minTier: Tier = "free"): Promise<AuthedCaller | Response> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json({ error: "Sign in required" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // getUser() validates the JWT with the Auth server (signature + expiry + user exists).
  // The anon/publishable key is not a user token, so it fails here.
  const { data: userData, error: userErr } = await client.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Sign in required" }, 401);

  const { data: ent, error: entErr } = await client.rpc("get_my_entitlement").maybeSingle();
  if (entErr || !ent) {
    console.error("entitlement lookup failed", entErr);
    return json({ error: "Could not verify access" }, 500);
  }
  const tier = ((ent as { tier?: Tier }).tier ?? "free") as Tier;
  const enforced = !!(ent as { enforce_tiers?: boolean }).enforce_tiers;

  if (enforced && RANK[tier] < RANK[minTier]) {
    return json({ error: "Upgrade required", required_tier: minTier, tier }, 403);
  }
  return { user: userData.user, tier, enforced, client };
}
