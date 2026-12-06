/**
 * Checkout entry point. Payments are not connected yet.
 * While the server flag enforce_tiers is off this does nothing, exactly like before.
 */
import { isTierEnforced } from "@/lib/entitlements";
import { toast } from "@/hooks/use-toast";

export function startCheckout(_tier: "tier1" | "tier2"): void {
  if (!isTierEnforced()) return;
  // TODO(stripe-checkout): create a Stripe Checkout session on the server for the
  // signed-in user (plan from _tier) and redirect to the returned URL.
  toast({ title: "Checkout coming soon" });
}
