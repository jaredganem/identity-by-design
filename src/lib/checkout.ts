/**
 * Checkout and billing entry points. The server (create-checkout / billing-portal)
 * creates the Stripe session for the signed-in user and returns its URL.
 * While the server flag enforce_tiers is off, startCheckout does nothing, exactly like before.
 * While CHECKOUT_ENABLED (src/lib/checkoutSwitch.ts) is false, startCheckout returns at once with no network call.
 */
import { supabase } from "@/integrations/supabase/client";
import { isTierEnforced } from "@/lib/entitlements";
import { CHECKOUT_ENABLED } from "@/lib/checkoutSwitch";
import { toast } from "@/hooks/use-toast";

export type CheckoutPlan = "monthly" | "annual" | "founders";
type LegacyTier = "tier1" | "tier2";

const PLANS: CheckoutPlan[] = ["monthly", "annual", "founders"];
/** Older callers pass an access tier. Every paid plan unlocks the same access. */
const TIER_PLAN: Record<LegacyTier, CheckoutPlan> = { tier1: "monthly", tier2: "annual" };

const CHECKOUT_ERRORS: Record<string, string> = {
  already_paid: "You already have a paid plan",
  not_configured: "Checkout is not available yet",
  live_mode_blocked: "Checkout is not available yet",
};
const PORTAL_ERRORS: Record<string, string> = {
  no_billing_account: "No billing account found",
  not_configured: "Billing is not available yet",
  live_mode_blocked: "Billing is not available yet",
};

/** Full-page navigation, kept in one place so tests can observe it. */
export const navigation = {
  go(url: string): void {
    window.location.assign(url);
  },
};

/** Calls an edge function and returns its url, or the server's error code. */
async function requestUrl(fn: string, body?: Record<string, unknown>): Promise<{ url?: string; code?: string }> {
  const { data, error } = await supabase.functions.invoke(fn, { method: "POST", body });
  if (error) {
    try {
      const parsed = await (error as { context?: Response }).context?.json();
      return { code: parsed?.error ?? "server_error" };
    } catch {
      return { code: "server_error" };
    }
  }
  const url = (data as { url?: unknown } | null)?.url;
  if (typeof url === "string" && url) return { url };
  return { code: (data as { error?: string } | null)?.error ?? "server_error" };
}

export async function startCheckout(planOrTier: CheckoutPlan | LegacyTier, plan?: CheckoutPlan): Promise<void> {
  if (!CHECKOUT_ENABLED) return;
  if (!isTierEnforced()) return;
  const chosen: CheckoutPlan = plan ?? (PLANS.includes(planOrTier as CheckoutPlan)
    ? (planOrTier as CheckoutPlan)
    : TIER_PLAN[planOrTier as LegacyTier]);

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    navigation.go("/auth");
    return;
  }
  try {
    const { url, code } = await requestUrl("create-checkout", { plan: chosen });
    if (url) {
      navigation.go(url);
      return;
    }
    toast({ variant: "destructive", title: CHECKOUT_ERRORS[code ?? ""] ?? "Could not start checkout" });
  } catch {
    toast({ variant: "destructive", title: "Could not start checkout" });
  }
}

export async function openBillingPortal(): Promise<void> {
  try {
    const { url, code } = await requestUrl("billing-portal");
    if (url) {
      navigation.go(url);
      return;
    }
    toast({ variant: "destructive", title: PORTAL_ERRORS[code ?? ""] ?? "Could not open billing" });
  } catch {
    toast({ variant: "destructive", title: "Could not open billing" });
  }
}
