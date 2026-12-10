import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECKOUT_ENABLED } from "@/lib/checkoutSwitch";

describe("checkout switch", () => {
  it("has the same value in the app copy and the edge function copy", () => {
    const server = readFileSync("supabase/functions/_shared/checkoutSwitch.ts", "utf8");
    expect(server).toContain(`export const CHECKOUT_ENABLED = ${CHECKOUT_ENABLED};`);
  });
});
