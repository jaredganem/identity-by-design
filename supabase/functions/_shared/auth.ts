// supabase/functions/_shared/auth.ts
// The ONE server-side access check for gated edge functions
// (transcribe-clip, personalize-prompts, build-track, verify-tier).
//
// requireUser(req, { minTier, fn }):
//  1. Verifies the caller's JWT with the Auth server (anon key / missing / forged tokens fail).
//  2. Reads the caller's EFFECTIVE tier from the database (get_my_entitlement, run with the
//     caller's own JWT so auth.uid() applies). Purchase, promo and subscription are combined there.
//  3. ONE flag: app_config.enforce_tiers. When false any signed-in user passes the tier check;
//     when true the minimum tier is enforced (403).
//  4. Daily per-user AI caps are enforced ALWAYS, whatever the flag says (429 daily_limit).
//     Caps come from app_config (ai_cap_transcribe / ai_cap_personalize / ai_cap_build_track).
import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

export type Tier = "free" | "tier1" | "tier2";
const RANK: Record<Tier, number> = { free: 0, tier1: 1, tier2: 2 };

/** Function name -> app_config column holding its daily cap, and the fallback default. */
const AI_CAPS: Record<string, { column: string; fallback: number }> = {
  "transcribe-clip": { column: "ai_cap_transcribe", fallback: 200 },
  "personalize-prompts": { column: "ai_cap_personalize", fallback: 20 },
  "build-track": { column: "ai_cap_build_track", fallback: 30 },
};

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

export interface RequireUserOptions {
  /** Minimum effective tier, enforced only when app_config.enforce_tiers is true. */
  minTier?: Tier;
  /** Edge function name. Functions listed in AI_CAPS get a daily per-user cap. */
  fn?: string;
}

/** Returns the caller, or a ready-to-send error Response (401/403/429/500). */
export async function requireUser(
  req: Request,
  options: RequireUserOptions | Tier = {},
): Promise<AuthedCaller | Response> {
  const opts: RequireUserOptions = typeof options === "string" ? { minTier: options } : options;
  const minTier: Tier = opts.minTier ?? "free";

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

  // Daily AI cap: always on, independent of enforce_tiers. Runs before any request
  // body is read, so an over-cap caller never reaches the paid AI call.
  const cap = opts.fn ? AI_CAPS[opts.fn] : undefined;
  if (cap && opts.fn) {
    let limit = cap.fallback;
    const { data: cfg } = await client
      .from("app_config")
      .select("ai_cap_transcribe, ai_cap_personalize, ai_cap_build_track")
      .maybeSingle();
    const configured = (cfg as Record<string, unknown> | null)?.[cap.column];
    if (typeof configured === "number" && Number.isFinite(configured)) limit = configured;

    const { data: allowed, error: capErr } = await client.rpc("bump_ai_usage", {
      p_fn: opts.fn,
      p_limit: limit,
    });
    if (capErr) {
      console.error("ai usage check failed", capErr);
      return json({ error: "Could not verify access" }, 500);
    }
    if (allowed !== true) return json({ error: "daily_limit" }, 429);
  }

  return { user: userData.user, tier, enforced, client };
}
