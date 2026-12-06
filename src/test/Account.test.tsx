import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  session: null as any,
  row: null as any,
  sub: null as any,
  toast: vi.fn(),
  signOut: vi.fn(async (_opts?: any) => ({ error: null })),
  invoke: vi.fn(async (_name?: string, _opts?: any) => ({ data: { ok: true }, error: null })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.session } }),
      getUser: async () => ({ data: { user: h.session?.user ?? null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: h.signOut,
    },
    rpc: async () => ({ data: h.row ? [h.row] : [], error: null }),
    from: () => ({
      select: () => ({
        maybeSingle: async () => ({ data: { enforce_tiers: false }, error: null }),
        eq: () => ({ maybeSingle: async () => ({ data: h.sub, error: null }) }),
      }),
    }),
    functions: { invoke: h.invoke },
  },
}));

vi.mock("@/hooks/use-toast", () => ({ toast: h.toast }));

import Account from "@/pages/Account";
import { navigation } from "@/lib/checkout";

const ROW = {
  tier: "tier2", purchased_tier: "free", promo_tier: "tier2", source: "promo", promo_code: "X",
  is_founding_member: false, expires_at: null, promo_expired: false, enforce_tiers: false,
  plan: "free", sub_status: "none", current_period_end: null, is_paid: true,
  free_recording_limit: 3, recordings_used: 0,
};

function renderAccount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/account"]}>
      <Routes>
        <Route path="/account" element={<Account />} />
        <Route path="/auth" element={<p>AUTH SCREEN</p>} />
        <Route path="/" element={<p>HOME SCREEN</p>} />
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.session = { user: { id: "u1", email: "qa@example.test" } };
  h.row = ROW;
  h.sub = null;
  h.signOut.mockClear();
  h.invoke.mockClear();
  h.toast.mockClear();
  localStorage.clear();
});

describe("Account page", () => {
  it("redirects a signed-out visitor to /auth", async () => {
    h.session = null;
    renderAccount();
    expect(await screen.findByText("AUTH SCREEN")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out on all devices" })).not.toBeInTheDocument();
  });

  it("shows email, plan, Manage subscription, Sign out on all devices and Delete account without any menu", async () => {
    renderAccount();
    expect(await screen.findByText("qa@example.test")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manage subscription" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign out on all devices" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeVisible();
    // plan rows come from the server entitlement
    await waitFor(() => expect(screen.getByText("Elite")).toBeInTheDocument());
    expect(screen.getByText("Promo")).toBeInTheDocument();
  });

  it("shows no Manage billing button when the subscription row has no Stripe customer", async () => {
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Manage subscription" }));
    expect(screen.getByText("No billing account yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage billing" })).not.toBeInTheDocument();

    cleanup();
    h.sub = { stripe_customer_id: null, stripe_subscription_id: null, status: "none" };
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Manage subscription" }));
    await waitFor(() => expect(screen.getByText("No billing account yet")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Manage billing" })).not.toBeInTheDocument();
  });

  it("shows Manage billing when the row has a Stripe customer, and it opens the billing portal", async () => {
    h.sub = { stripe_customer_id: "cus_1", stripe_subscription_id: null, status: "active" };
    h.invoke.mockResolvedValueOnce({ data: { url: "https://billing.stripe.test/p/session" }, error: null } as any);
    const go = vi.spyOn(navigation, "go").mockImplementation(() => {});
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Manage subscription" }));
    fireEvent.click(await screen.findByRole("button", { name: "Manage billing" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://billing.stripe.test/p/session"));
    expect(h.invoke).toHaveBeenCalledWith("billing-portal", { method: "POST", body: undefined });
    go.mockRestore();
  });

  it("tells a subscriber that deleting cancels the subscription first, and nobody else", async () => {
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    await screen.findByRole("button", { name: "Delete my account" });
    expect(screen.queryByText("Deleting your account cancels your subscription first.")).not.toBeInTheDocument();

    cleanup();
    h.sub = { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1", status: "active" };
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    expect(await screen.findByText("Deleting your account cancels your subscription first.")).toBeInTheDocument();
  });

  it("Sign out signs out everywhere, clears cached lead state and goes home", async () => {
    localStorage.setItem("smfm_lead", "{}");
    localStorage.setItem("smfm_pending_promo", "VIP");
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out on all devices" }));
    expect(await screen.findByText("HOME SCREEN")).toBeInTheDocument();
    expect(h.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(localStorage.getItem("smfm_lead")).toBeNull();
    expect(localStorage.getItem("smfm_pending_promo")).toBeNull();
  });

  it("delete dialog requires typing DELETE before it calls delete-account", async () => {
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    const confirm = await screen.findByRole("button", { name: "Delete my account" });
    expect(confirm).toBeDisabled();

    const input = screen.getByLabelText("Type DELETE to confirm");
    fireEvent.change(input, { target: { value: "delete" } });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(h.invoke).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "DELETE" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith("delete-account", { method: "POST" }));
    expect(await screen.findByText("HOME SCREEN")).toBeInTheDocument();
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps the account when the server reports an active subscription", async () => {
    h.invoke.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: "active_subscription" }) } },
    } as any);
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    fireEvent.change(await screen.findByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalled());
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Your subscription could not be canceled" })));
    expect(h.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
  });
});
