import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  session: null as any,
  row: null as any,
  rpcError: null as any,
  configRow: { enforce_tiers: false } as any,
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: h.session } }),
      getUser: async () => ({ data: { user: h.session?.user ?? null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    rpc: (...args: any[]) => {
      h.rpc(...args);
      return Promise.resolve({ data: h.row ? [h.row] : [], error: h.rpcError });
    },
    from: (table: string) => ({
      select: () => ({
        maybeSingle: async () => ({ data: table === "app_config" ? h.configRow : null, error: null }),
        eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      }),
    }),
  },
}));

import {
  fetchEntitlement, mapEntitlementRow, isTierEnforced, setTierEnforced, isOverFreeLimit, isFreeLimitError,
} from "@/lib/entitlements";
import { useTier } from "@/hooks/use-tier";

const SERVER_ROW = {
  tier: "tier2", purchased_tier: "free", promo_tier: null, source: "stripe", promo_code: null,
  is_founding_member: false, expires_at: null, promo_expired: false, enforce_tiers: true,
  plan: "monthly", sub_status: "active", current_period_end: "2027-01-06T00:00:00Z",
  is_paid: true, free_recording_limit: 3, recordings_used: 5,
};
const FREE_ROW = {
  ...SERVER_ROW, tier: "free", source: "default", plan: "free", sub_status: "none",
  current_period_end: null, is_paid: false, recordings_used: 3,
};

let getItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  h.session = { user: { id: "u1", email: "a@example.test" } };
  h.row = SERVER_ROW;
  h.rpcError = null;
  h.configRow = { enforce_tiers: false };
  h.rpc.mockClear();
  setTierEnforced(false);
  localStorage.clear();
  // Poison localStorage with everything a tampering user might try.
  localStorage.setItem("smfm_tier", "tier2");
  localStorage.setItem("tier", "tier2");
  localStorage.setItem("smfm_promo", "VIP");
  localStorage.setItem("smfm_lead", JSON.stringify({ email: "x@example.test", promo_tier: "vip", tier: "tier2" }));
  getItem = vi.spyOn(Storage.prototype, "getItem");
});
afterEach(() => { getItem.mockRestore(); });

describe("mapEntitlementRow", () => {
  it("maps a server row field for field", () => {
    expect(mapEntitlementRow(SERVER_ROW)).toEqual(SERVER_ROW);
  });

  it("falls back to the locked side for missing or unknown values", () => {
    expect(mapEntitlementRow({ tier: "superadmin", plan: "gold", sub_status: "??", enforce_tiers: "yes" })).toMatchObject({
      tier: "free", plan: "free", sub_status: "none", enforce_tiers: false, is_paid: false,
      free_recording_limit: 3, recordings_used: 0, current_period_end: null,
    });
    expect(mapEntitlementRow(null)).toBeNull();
  });
});

describe("fetchEntitlement", () => {
  it("returns the server row via get_my_entitlement and never reads localStorage", async () => {
    const ent = await fetchEntitlement();
    expect(h.rpc).toHaveBeenCalledWith("get_my_entitlement");
    expect(ent).toEqual(SERVER_ROW);
    expect(isTierEnforced()).toBe(true);
    expect(getItem).not.toHaveBeenCalled();
  });

  it("signed out: no entitlement, flag read from the server config, no localStorage read", async () => {
    h.session = null;
    h.configRow = { enforce_tiers: true };
    expect(await fetchEntitlement()).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(isTierEnforced()).toBe(true);
    expect(getItem).not.toHaveBeenCalled();
  });
});

describe("useTier", () => {
  it("uses the server tier even when localStorage claims tier2", async () => {
    h.row = FREE_ROW;
    const { result } = renderHook(() => useTier());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tier).toBe("free");
    expect(result.current.enforceTiers).toBe(true);
    expect(result.current.entitlement).toEqual(FREE_ROW);
    expect(getItem).not.toHaveBeenCalled();
  });

  it("exposes the paid server plan", async () => {
    const { result } = renderHook(() => useTier());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tier).toBe("tier2");
    expect(result.current.entitlement?.plan).toBe("monthly");
    expect(result.current.entitlement?.sub_status).toBe("active");
  });

  it("signed out is free", async () => {
    h.session = null;
    const { result } = renderHook(() => useTier());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tier).toBe("free");
    expect(result.current.enforceTiers).toBe(false);
    expect(result.current.entitlement).toBeNull();
  });
});

describe("free limit helpers", () => {
  it("is over the limit only when enforced, unpaid and at the limit", () => {
    expect(isOverFreeLimit(mapEntitlementRow(FREE_ROW))).toBe(true);
    expect(isOverFreeLimit(mapEntitlementRow({ ...FREE_ROW, recordings_used: 2 }))).toBe(false);
    expect(isOverFreeLimit(mapEntitlementRow({ ...FREE_ROW, enforce_tiers: false }))).toBe(false);
    expect(isOverFreeLimit(mapEntitlementRow(SERVER_ROW))).toBe(false);
    expect(isOverFreeLimit(null)).toBe(false);
  });

  it("recognises the database error", () => {
    expect(isFreeLimitError({ message: "free_limit_reached" })).toBe(true);
    expect(isFreeLimitError({ message: "duplicate key" })).toBe(false);
  });
});
