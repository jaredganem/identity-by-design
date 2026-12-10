import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: null as any,
  invoke: vi.fn(async (_name?: string, _opts?: any): Promise<any> => ({ data: { url: "https://checkout.stripe.test/c/pay" }, error: null })),
  toast: vi.fn(),
  checkoutEnabled: true,
}));

vi.mock("@/lib/checkoutSwitch", () => ({
  get CHECKOUT_ENABLED() {
    return h.checkoutEnabled;
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: h.session } }) },
    functions: { invoke: h.invoke },
  },
}));
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast }));

import { navigation, openBillingPortal, startCheckout } from "@/lib/checkout";
import { setTierEnforced } from "@/lib/entitlements";

const go = vi.spyOn(navigation, "go").mockImplementation(() => {});

beforeEach(() => {
  h.session = { user: { id: "u1" } };
  h.invoke.mockReset().mockResolvedValue({ data: { url: "https://checkout.stripe.test/c/pay" }, error: null });
  h.toast.mockReset();
  go.mockClear();
  setTierEnforced(true);
  h.checkoutEnabled = true;
});

describe("startCheckout", () => {
  it("makes no network call while the checkout switch is off, even with enforce_tiers on", async () => {
    h.checkoutEnabled = false;
    setTierEnforced(true);
    await startCheckout("monthly");
    await startCheckout("annual");
    await startCheckout("founders");
    await startCheckout("tier2");
    expect(h.invoke).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it("does nothing while enforce_tiers is off", async () => {
    setTierEnforced(false);
    await startCheckout("monthly");
    await startCheckout("tier2");
    expect(h.invoke).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it.each(["monthly", "annual", "founders"] as const)("invokes create-checkout with plan %s and redirects to the returned url", async (plan) => {
    await startCheckout(plan);
    expect(h.invoke).toHaveBeenCalledTimes(1);
    expect(h.invoke).toHaveBeenCalledWith("create-checkout", { method: "POST", body: { plan } });
    expect(go).toHaveBeenCalledWith("https://checkout.stripe.test/c/pay");
  });

  it("maps older tier callers: tier2 to annual, tier1 to monthly, unless a plan is passed", async () => {
    await startCheckout("tier2");
    expect(h.invoke).toHaveBeenLastCalledWith("create-checkout", { method: "POST", body: { plan: "annual" } });
    await startCheckout("tier1");
    expect(h.invoke).toHaveBeenLastCalledWith("create-checkout", { method: "POST", body: { plan: "monthly" } });
    await startCheckout("tier2", "founders");
    expect(h.invoke).toHaveBeenLastCalledWith("create-checkout", { method: "POST", body: { plan: "founders" } });
  });

  it("sends a signed-out visitor to /auth without calling the server", async () => {
    h.session = null;
    await startCheckout("annual");
    expect(go).toHaveBeenCalledWith("/auth");
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it("shows a toast and does not redirect when the server refuses", async () => {
    h.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: "already_paid" }) } } });
    await startCheckout("monthly");
    expect(go).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "You already have a paid plan" }));

    h.invoke.mockRejectedValue(new Error("network"));
    await startCheckout("monthly");
    expect(go).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Could not start checkout" }));
  });
});

describe("openBillingPortal", () => {
  it("invokes billing-portal and redirects to the returned url", async () => {
    h.invoke.mockResolvedValue({ data: { url: "https://billing.stripe.test/p/1" }, error: null });
    await openBillingPortal();
    expect(h.invoke).toHaveBeenCalledWith("billing-portal", { method: "POST", body: undefined });
    expect(go).toHaveBeenCalledWith("https://billing.stripe.test/p/1");
  });

  it("shows a toast when there is no billing account", async () => {
    h.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: "no_billing_account" }) } } });
    await openBillingPortal();
    expect(go).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "No billing account found" }));
  });
});
