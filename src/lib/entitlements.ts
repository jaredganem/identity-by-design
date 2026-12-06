/**
 * Server-side entitlements. The effective tier is ALWAYS computed in the
 * database (get_my_entitlement). Nothing in localStorage grants access.
 */
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import type { UserTier } from "@/lib/tierAccess";

export const PENDING_PROMO_KEY = "smfm_pending_promo";
export const TIER_REFRESH_EVENT = "tier-refresh";

export const FREE_LIMIT_EVENT = "free-limit-reached";

export type Plan = "free" | "monthly" | "annual" | "founders";
export type SubStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "none";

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
  plan: Plan;
  sub_status: SubStatus;
  current_period_end: string | null;
  is_paid: boolean;
  free_recording_limit: number;
  recordings_used: number;
}

const TIERS: UserTier[] = ["free", "tier1", "tier2"];
const PLANS: Plan[] = ["free", "monthly", "annual", "founders"];
const STATUSES: SubStatus[] = ["active", "trialing", "past_due", "canceled", "incomplete", "none"];

function asTier(v: unknown): UserTier {
  return TIERS.includes(v as UserTier) ? (v as UserTier) : "free";
}

/** Normalise one get_my_entitlement row. Unknown or missing values fall back to the safe side. */
export function mapEntitlementRow(row: any): Entitlement | null {
  if (!row || typeof row !== "object") return null;
  const tier = asTier(row.tier);
  return {
    tier,
    purchased_tier: asTier(row.purchased_tier),
    promo_tier: row.promo_tier ? asTier(row.promo_tier) : null,
    source: typeof row.source === "string" ? row.source : "default",
    promo_code: row.promo_code ?? null,
    is_founding_member: !!row.is_founding_member,
    expires_at: row.expires_at ?? null,
    promo_expired: !!row.promo_expired,
    enforce_tiers: row.enforce_tiers === true,
    plan: PLANS.includes(row.plan) ? row.plan : "free",
    sub_status: STATUSES.includes(row.sub_status) ? row.sub_status : "none",
    current_period_end: row.current_period_end ?? null,
    is_paid: typeof row.is_paid === "boolean" ? row.is_paid : tier !== "free",
    free_recording_limit: Number.isFinite(Number(row.free_recording_limit)) ? Number(row.free_recording_limit) : 3,
    recordings_used: Number.isFinite(Number(row.recordings_used)) ? Number(row.recordings_used) : 0,
  };
}

// ─── The ONE flag ─────────────────────────────────────────
// app_config.enforce_tiers, as last reported by the server. Held in memory only:
// it is never written to or read from localStorage. Until the server answers it is
// false, which matches launch behaviour; the server enforces the real rules either way.
let enforceTiers = false;

export function isTierEnforced(): boolean {
  return enforceTiers;
}

export function setTierEnforced(value: boolean): void {
  enforceTiers = value === true;
}

/** Read the flag for a signed-out visitor (app_config is publicly readable). */
export async function fetchEnforceTiers(): Promise<boolean> {
  try {
    const { data, error } = await (supabase.from as any)("app_config").select("enforce_tiers").maybeSingle();
    if (!error && data) setTierEnforced(data.enforce_tiers === true);
  } catch (e) {
    console.warn("[entitlements] flag lookup failed", e);
  }
  return enforceTiers;
}

export async function fetchEntitlement(): Promise<Entitlement | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    await fetchEnforceTiers();
    return null;
  }
  const { data, error } = await (supabase.rpc as any)("get_my_entitlement");
  if (error) {
    console.warn("[entitlements] lookup failed", error.message);
    return null;
  }
  const ent = mapEntitlementRow(Array.isArray(data) ? data[0] : data);
  if (ent) setTierEnforced(ent.enforce_tiers);
  return ent;
}

/** True when the server says this free account has used its recording allowance. */
export function isOverFreeLimit(ent: Entitlement | null): boolean {
  return !!ent && ent.enforce_tiers && !ent.is_paid && ent.recordings_used >= ent.free_recording_limit;
}

/** True for the database error raised by the free recording limit. */
export function isFreeLimitError(err: unknown): boolean {
  const message = typeof err === "string" ? err : (err as { message?: string } | null)?.message;
  return typeof message === "string" && message.includes("free_limit_reached");
}

export function notifyFreeLimitReached(): void {
  window.dispatchEvent(new Event(FREE_LIMIT_EVENT));
}

/** Keys holding cached lead / gate state on this device. None of them grants access. */
const LOCAL_ACCOUNT_KEYS = ["smfm_lead", "smfm_pending_promo", "smfm_free_download_used", "smfm_ref_code"];

/** Clear cached lead and gate state after sign-out or account deletion. */
export function clearLocalAccountState(): void {
  for (const key of LOCAL_ACCOUNT_KEYS) {
    try { localStorage.removeItem(key); } catch {}
  }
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
