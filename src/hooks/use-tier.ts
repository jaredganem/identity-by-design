/**
 * React hook for the current user's EFFECTIVE tier.
 * The tier comes only from the server (get_my_entitlement): purchase tier vs.
 * active promo/trial, whichever is higher. Signed-out users are "free".
 */

import { useState, useEffect, useCallback } from "react";
import { checkTier, type UserTier, type TierInfo } from "@/lib/tierAccess";
import { TRIAL_GRACE_PERIOD_DAYS } from "@/lib/featureTiers";
import { fetchEntitlement, TIER_REFRESH_EVENT } from "@/lib/entitlements";
import { supabase } from "@/integrations/supabase/client";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface UseTierResult extends TierInfo {
  loading: boolean;
  refresh: () => Promise<void>;
  /** Days remaining on trial, or null if not a trial */
  trialDaysRemaining: number | null;
  /** True if trial expired */
  trialExpired: boolean;
  /** True if within grace period (last N days of trial) */
  trialGracePeriod: boolean;
  /** The tier label for display ("Pro" / "Elite") */
  tierLabel: string;
}

const TIER_LABELS: Record<UserTier, string> = { free: "Free", tier1: "Pro", tier2: "Elite" };

export function useTier(): UseTierResult {
  const [tierInfo, setTierInfo] = useState<TierInfo>({
    tier: "free" as UserTier,
    purchaseDate: null,
    paymentReference: null,
  });
  const [loading, setLoading] = useState(true);
  const [trialDaysRemaining, setTrialDaysRemaining] = useState<number | null>(null);
  const [trialExpired, setTrialExpired] = useState(false);
  const [trialGracePeriod, setTrialGracePeriod] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [ent, purchase] = await Promise.all([fetchEntitlement(), checkTier()]);

    setTierInfo({
      tier: ent?.tier ?? "free",
      purchaseDate: purchase.purchaseDate,
      paymentReference: purchase.paymentReference,
    });

    let days: number | null = null;
    if (ent?.expires_at) {
      days = Math.ceil((new Date(ent.expires_at).getTime() - Date.now()) / DAY_MS);
    }
    const expired = !!ent?.promo_expired;
    setTrialDaysRemaining(days);
    setTrialExpired(expired);
    setTrialGracePeriod(!expired && days !== null && days <= TRIAL_GRACE_PERIOD_DAYS);
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { refresh(); });
    const onRefresh = () => { refresh(); };
    window.addEventListener(TIER_REFRESH_EVENT, onRefresh);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener(TIER_REFRESH_EVENT, onRefresh);
    };
  }, [refresh]);

  return {
    ...tierInfo,
    loading,
    refresh,
    trialDaysRemaining,
    trialExpired,
    trialGracePeriod,
    tierLabel: TIER_LABELS[tierInfo.tier] || "Free",
  };
}
