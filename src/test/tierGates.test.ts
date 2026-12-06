import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  canSave, canDownload, canEditPrompts, canAccessLibrary, canCloudSync,
  canTrackProgress, canAccessAI, canBuildTracks, meetsMinimumTier,
} from "@/lib/tierAccess";
import { setTierEnforced } from "@/lib/entitlements";
import { hasUsedFreeDownload, markFreeDownloadUsed } from "@/lib/freeDownloadGate";

const tier1Gates = [canSave, canDownload, canEditPrompts, canAccessLibrary, canCloudSync, canTrackProgress];
const tier2Gates = [canAccessAI, canBuildTracks];

describe("gates with enforce_tiers false", () => {
  beforeEach(() => { setTierEnforced(false); localStorage.clear(); });

  it("unlocks every gate for a free user", () => {
    for (const gate of [...tier1Gates, ...tier2Gates]) expect(gate("free")).toBe(true);
    expect(meetsMinimumTier("free", "tier2")).toBe(true);
  });

  it("ignores the used-free-download marker", () => {
    markFreeDownloadUsed();
    expect(hasUsedFreeDownload()).toBe(false);
  });
});

describe("gates with enforce_tiers true", () => {
  beforeEach(() => { setTierEnforced(true); localStorage.clear(); });

  it("locks every gate for a free user", () => {
    for (const gate of [...tier1Gates, ...tier2Gates]) expect(gate("free")).toBe(false);
    expect(meetsMinimumTier("free", "tier1")).toBe(false);
  });

  it("tier1 gets save/download gates but not AI gates", () => {
    for (const gate of tier1Gates) expect(gate("tier1")).toBe(true);
    for (const gate of tier2Gates) expect(gate("tier1")).toBe(false);
    expect(meetsMinimumTier("tier1", "tier2")).toBe(false);
  });

  it("tier2 gets everything", () => {
    for (const gate of [...tier1Gates, ...tier2Gates]) expect(gate("tier2")).toBe(true);
  });

  it("a tier value planted in localStorage unlocks nothing", () => {
    localStorage.setItem("smfm_tier", "tier2");
    localStorage.setItem("tier", "tier2");
    localStorage.setItem("smfm_promo", "VIP");
    expect(canSave("free")).toBe(false);
    expect(canAccessAI("free")).toBe(false);
  });

  it("applies the used-free-download marker", () => {
    expect(hasUsedFreeDownload()).toBe(false);
    markFreeDownloadUsed();
    expect(hasUsedFreeDownload()).toBe(true);
  });
});
