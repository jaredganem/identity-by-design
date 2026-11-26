/**
 * Server-side entitlements. The effective tier is ALWAYS computed in the
 * database (get_my_entitlement). Nothing in localStorage grants access.
 */
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import type { UserTier } from "@/lib/tierAccess";

export const PENDING_PROMO_KEY = "smfm_pending_promo";
export const TIER_REFRESH_EVENT = "tier-refresh";

export interface Entitlement {
  tier: UserTier;
  purchased_tier: UserTier;
  promo_tier: UserTier | null;
  source: string;
  promo_code: string | null;
  is_founding_member: boolean;
  expires_at: string | null;
  promo_expired: boolean;
  enforce_tiers: boolean;
}

export async function fetchEntitlement(): Promise<Entitlement | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await (supabase.rpc as any)("get_my_entitlement");
  if (error) {
    console.warn("[entitlements] lookup failed", error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return (row as Entitlement) ?? null;
}

const ERROR_TEXT: Record<string, string> = {
  invalid_code: "That code isn't valid.",
  already_redeemed: "You've already used this code.",
  email_not_verified: "Confirm your email first, then try again.",
  too_many_attempts: "Too many tries. Please wait an hour.",
  not_authenticated: "Sign in first.",
};

export interface RedeemResult {
  ok: boolean;
  error: string | null;
  errorCode: string | null;
  tier: UserTier | null;
  expires_at: string | null;
}

export async function redeemPromoCode(code: string): Promise<RedeemResult> {
  const { data, error } = await (supabase.rpc as any)("redeem_promo_code", { p_code: code });
  if (error) {
    return { ok: false, error: "Something went wrong. Please try again.", errorCode: "rpc_error", tier: null, expires_at: null };
  }
  const row = (Array.isArray(data) ? data[0] : data) || {};
  const errorCode: string | null = row.error ?? null;
  return {
    ok: !!row.ok,
    errorCode,
    error: errorCode ? ERROR_TEXT[errorCode] ?? "That code couldn't be applied." : null,
    tier: row.tier ?? null,
    expires_at: row.expires_at ?? null,
  };
}

export function notifyTierChanged() {
  window.dispatchEvent(new Event(TIER_REFRESH_EVENT));
}

const DEFINITIVE = new Set(["invalid_code", "already_redeemed"]);
let legacyClaimedFor: string | null = null;

/** Run after sign-in: carry over legacy promos, then redeem any pending code. */
export async function applyPendingPromo(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;

  if (legacyClaimedFor !== session.user.id) {
    legacyClaimedFor = session.user.id;
    try {
      await (supabase.rpc as any)("claim_legacy_promo");
    } catch (e) {
      console.warn("[entitlements] legacy claim failed", e);
    }
  }

  let pending: string | null = null;
  try { pending = localStorage.getItem(PENDING_PROMO_KEY); } catch {}
  if (pending) {
    const result = await redeemPromoCode(pending);
    if (result.ok || (result.errorCode && DEFINITIVE.has(result.errorCode))) {
      try { localStorage.removeItem(PENDING_PROMO_KEY); } catch {}
    }
    if (result.ok) {
      toast({ title: "Promo code applied ✓", description: "Your access has been upgraded." });
    } else if (result.error) {
      toast({ variant: "destructive", title: "Promo code not applied", description: result.error });
    }
  }
  notifyTierChanged();
}
