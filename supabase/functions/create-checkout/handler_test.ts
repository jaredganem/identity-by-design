// DENO_NO_PACKAGE_JSON=1 deno test --allow-env --allow-net --allow-read supabase/functions/create-checkout/handler_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { CHECKOUT_ENABLED } from "../_shared/checkoutSwitch.ts";
import { type CheckoutDeps, handleCreateCheckout } from "./handler.ts";

function post(): Request {
  return new Request("https://example.test/create-checkout", {
    method: "POST",
    headers: { Authorization: "Bearer some-token", "Content-Type": "application/json" },
    body: JSON.stringify({ plan: "monthly" }),
  });
}

function spyDeps(enabled?: boolean) {
  const calls = { requireUser: 0, getStripe: 0 };
  const deps = {
    enabled: enabled ?? CHECKOUT_ENABLED,
    requireUser: () => {
      calls.requireUser++;
      throw new Error("requireUser must not be reached");
    },
    getStripe: () => {
      calls.getStripe++;
      throw new Error("getStripe must not be reached");
    },
  } as unknown as CheckoutDeps;
  return { calls, deps };
}

Deno.test("switch off: POST returns 503 checkout_disabled with CORS headers, before requireUser and getStripe", async () => {
  const { calls, deps } = spyDeps(false);
  const res = await handleCreateCheckout(post(), deps);
  assertEquals(res.status, 503);
  assertEquals(await res.json(), { error: "checkout_disabled" });
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(calls, { requireUser: 0, getStripe: 0 });
});

Deno.test({
  name: "shipped switch value: POST returns 503 checkout_disabled and getStripe is never reached",
  ignore: CHECKOUT_ENABLED,
  fn: async () => {
    const { calls, deps } = spyDeps();
    const res = await handleCreateCheckout(post(), deps);
    assertEquals(res.status, 503);
    assertEquals(await res.json(), { error: "checkout_disabled" });
    assertEquals(calls.getStripe, 0);
  },
});

Deno.test("both copies of the switch hold the same value", async () => {
  const client = await Deno.readTextFile(new URL("../../../src/lib/checkoutSwitch.ts", import.meta.url));
  const match = client.match(/export const CHECKOUT_ENABLED = (true|false);/);
  assertEquals(match?.[1], String(CHECKOUT_ENABLED));
});
