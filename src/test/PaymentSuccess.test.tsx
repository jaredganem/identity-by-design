import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { UseTierResult } from "@/hooks/use-tier";
import type { ReactNode } from "react";

const h = vi.hoisted(() => ({
  loading: true,
  tier: "free" as UseTierResult["tier"],
  entitlement: null as UseTierResult["entitlement"],
  refresh: vi.fn<() => Promise<void>>(),
}));

vi.mock("@/hooks/use-tier", () => ({ useTier: () => h }));
vi.mock("@/components/SacredGeometry", () => ({ default: () => null }));
// Keep animation timing out of the redirect behavior tests.
vi.mock("framer-motion", () => ({
  motion: { div: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ) },
}));

import PaymentSuccess from "@/pages/PaymentSuccess";

function Page({ url = "/payment-success?tier=tier2" }: { url?: string }) {
  return (
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/payment-success" element={<PaymentSuccess />} />
        <Route path="/" element={<p>HOME SCREEN</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  h.loading = true;
  h.tier = "free";
  h.entitlement = null;
  h.refresh.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe("PaymentSuccess server result", () => {
  it("waits through loading then keeps a free user on the page despite the tier2 URL", async () => {
    const view = render(<Page />);
    await advance(6000);
    expect(screen.getByText("Checking your plan")).toBeVisible();
    expect(screen.getByText("One moment")).toBeVisible();
    expect(screen.queryByText(/Redirecting in/)).not.toBeInTheDocument();

    h.loading = false;
    view.rerender(<Page />);
    expect(screen.getByText("No paid plan found")).toBeVisible();
    expect(screen.getByText("Current plan: Free")).toBeVisible();
    await advance(10000);
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to home" }));
    expect(screen.getByText("HOME SCREEN")).toBeInTheDocument();
  });

  it.each(["tier1", "tier2"] as const)("starts the five-second redirect only after %s is confirmed", async (tier) => {
    const view = render(<Page />);
    await advance(6000);
    h.loading = false;
    h.tier = tier;
    h.entitlement = { tier } as UseTierResult["entitlement"];
    view.rerender(<Page />);
    expect(screen.getByText(tier === "tier1" ? "You're now Pro." : "You're now Elite.")).toBeVisible();
    expect(screen.getByText("Redirecting in 5s...")).toBeInTheDocument();
    await advance(4999);
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
    await advance(1);
    expect(screen.getByText("HOME SCREEN")).toBeInTheDocument();
  });

  it("shows free state if no entitlement is returned, even with a stale paid tier", async () => {
    h.loading = false;
    h.tier = "tier2";
    render(<Page />);
    await advance(6000);
    expect(screen.getByText("No paid plan found")).toBeVisible();
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
  });

  it("shows free state on lookup rejection instead of remaining loading", async () => {
    h.refresh.mockRejectedValue(new Error("lookup failed"));
    render(<Page />);
    await advance(6000);
    expect(screen.getByText("No paid plan found")).toBeVisible();
    expect(screen.getByText("Current plan: Free")).toBeVisible();
    expect(screen.queryByText("Checking your plan")).not.toBeInTheDocument();
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
  });

  describe("with session_id (webhook lag)", () => {
    const URL = "/payment-success?session_id=cs_test_123&tier=tier2";

    it("keeps re-checking every 2 seconds for 20 seconds, then shows the free state", async () => {
      h.loading = false;
      h.entitlement = { tier: "free" } as UseTierResult["entitlement"];
      render(<Page url={URL} />);
      await advance(0);
      expect(h.refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Checking your plan")).toBeVisible();

      await advance(2000);
      expect(h.refresh).toHaveBeenCalledTimes(2);
      await advance(17999);
      expect(h.refresh).toHaveBeenCalledTimes(10);
      expect(screen.getByText("Checking your plan")).toBeVisible();
      expect(screen.queryByText("No paid plan found")).not.toBeInTheDocument();

      await advance(1);
      expect(h.refresh).toHaveBeenCalledTimes(11);
      expect(screen.getByText("No paid plan found")).toBeVisible();
      expect(screen.getByText("Current plan: Free")).toBeVisible();

      await advance(10000);
      expect(h.refresh).toHaveBeenCalledTimes(11);
      expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
    });

    it("stops re-checking and starts the paid redirect once the server reports a paid plan", async () => {
      h.loading = false;
      h.entitlement = { tier: "free" } as UseTierResult["entitlement"];
      const view = render(<Page url={URL} />);
      await advance(4000);
      expect(screen.getByText("Checking your plan")).toBeVisible();
      const calls = h.refresh.mock.calls.length;

      h.tier = "tier2";
      h.entitlement = { tier: "tier2" } as UseTierResult["entitlement"];
      view.rerender(<Page url={URL} />);
      expect(screen.getByText("You're now Elite.")).toBeVisible();
      await advance(4999);
      expect(h.refresh).toHaveBeenCalledTimes(calls);
      expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
      await advance(1);
      expect(screen.getByText("HOME SCREEN")).toBeInTheDocument();
    });

    it("the session_id value and tier parameter never grant a plan on their own", async () => {
      h.loading = false;
      h.tier = "tier2";
      render(<Page url={URL} />);
      await advance(21000);
      expect(screen.getByText("No paid plan found")).toBeVisible();
      expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
    });
  });
});
