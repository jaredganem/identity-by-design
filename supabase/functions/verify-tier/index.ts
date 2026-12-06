import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders, json, requireUser } from "../_shared/auth.ts";

const LABEL: Record<string, string> = { free: "free", tier1: "pro", tier2: "elite" };

// Returns ONLY the caller's own entitlement. Any email in the body is ignored.
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const caller = await requireUser(req, { minTier: "free", fn: "verify-tier" });
  if (caller instanceof Response) return caller;
  try {
    const { data, error } = await caller.client.rpc("get_my_entitlement").maybeSingle();
    if (error || !data) {
      console.error("verify-tier entitlement error:", error);
      return json({ error: "Something went wrong" }, 500);
    }
    const ent = data as { tier: string; is_founding_member: boolean; promo_code: string | null };
    return json({
      tier: LABEL[ent.tier] ?? "free",
      is_founding_member: !!ent.is_founding_member,
      promo_tier: ent.promo_code,
      source: "database",
    });
  } catch (err) {
    console.error("verify-tier unexpected error:", err);
    return json({ error: "Something went wrong" }, 500);
  }
});
