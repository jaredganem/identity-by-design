import { describe, it, expect } from "vitest";
import { tierLabel } from "@/lib/featureTiers";

describe("tierLabel", () => {
  it("names tier1 Pro", () => {
    expect(tierLabel("tier1")).toBe("Pro");
  });

  it("names tier2 Elite", () => {
    expect(tierLabel("tier2")).toBe("Elite");
  });

  it("has no label for free or unknown tiers", () => {
    expect(tierLabel("free")).toBeNull();
    expect(tierLabel(null)).toBeNull();
    expect(tierLabel(undefined)).toBeNull();
  });
});
