// deno test --allow-env --allow-net --allow-read supabase/functions/_shared/stripe_test.ts
import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import {
  allowedOrigin,
  cancelSubscriptionNow,
  getStripe,
  mapStripeStatus,
  planFromPrice,
  resolvePriceId,
  StripeConfigError,
  stripeConfigProblem,
  toSubscriptionRow,
} from "./stripe.ts";

const env = (vars: Record<string, string>) => (name: string) => vars[name];

Deno.test("guard: missing key is not_configured", () => {
  assertEquals(stripeConfigProblem(env({})), "not_configured");
  const err = assertThrows(() => getStripe(env({})), StripeConfigError);
  assertEquals(err.code, "not_configured");
});

Deno.test("guard: sk_live_ and rk_live_ are blocked unless STRIPE_ALLOW_LIVE is exactly true", () => {
  for (const key of ["sk_live_abc", "rk_live_abc"]) {
    assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: key })), "live_mode_blocked");
    assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: key, STRIPE_ALLOW_LIVE: "TRUE" })), "live_mode_blocked");
    assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: key, STRIPE_ALLOW_LIVE: "1" })), "live_mode_blocked");
    const err = assertThrows(() => getStripe(env({ STRIPE_SECRET_KEY: key })), StripeConfigError);
    assertEquals(err.code, "live_mode_blocked");
    assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: key, STRIPE_ALLOW_LIVE: "true" })), null);
  }
});

Deno.test("guard: test keys pass", () => {
  assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: "sk_test_abc" })), null);
  assertEquals(stripeConfigProblem(env({ STRIPE_SECRET_KEY: "rk_test_abc" })), null);
  assert(getStripe(env({ STRIPE_SECRET_KEY: "sk_test_abc" })));
});

Deno.test("planFromPrice: env ids first, then lookup keys", () => {
  const e = env({ STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_FOUNDERS: "price_f" });
  assertEquals(planFromPrice({ id: "price_m" }, e), "monthly");
  assertEquals(planFromPrice({ id: "price_f", lookup_key: "ibd_annual" }, e), "founders");
  assertEquals(planFromPrice({ id: "price_x", lookup_key: "ibd_annual" }, e), "annual");
  assertEquals(planFromPrice({ id: "price_x", lookup_key: "ibd_monthly" }, env({})), "monthly");
  assertEquals(planFromPrice({ id: "price_x", lookup_key: "ibd_founders" }, env({})), "founders");
  assertEquals(planFromPrice({ id: "price_x", lookup_key: "other" }, e), null);
  assertEquals(planFromPrice({ id: "price_x" }, env({})), null);
  assertEquals(planFromPrice(null, e), null);
});

Deno.test("resolvePriceId: env id wins, otherwise active price by lookup_key", async () => {
  const calls: unknown[] = [];
  const stripe = {
    prices: {
      list: (params: { lookup_keys: string[]; active: boolean; limit: number }) => {
        calls.push(params);
        return Promise.resolve({ data: params.lookup_keys[0] === "ibd_annual" ? [{ id: "price_lookup" }] : [] });
      },
    },
  };
  assertEquals(await resolvePriceId(stripe, "monthly", env({ STRIPE_PRICE_MONTHLY: "price_env" })), "price_env");
  assertEquals(calls.length, 0);
  assertEquals(await resolvePriceId(stripe, "annual", env({})), "price_lookup");
  assertEquals(calls[0], { lookup_keys: ["ibd_annual"], active: true, limit: 1 });
  await assertRejects(() => resolvePriceId(stripe, "founders", env({})));
});

Deno.test("mapStripeStatus", () => {
  assertEquals(mapStripeStatus("active"), "active");
  assertEquals(mapStripeStatus("trialing"), "trialing");
  assertEquals(mapStripeStatus("past_due"), "past_due");
  assertEquals(mapStripeStatus("incomplete"), "incomplete");
  for (const s of ["canceled", "unpaid", "incomplete_expired"]) assertEquals(mapStripeStatus(s), "canceled");
});

Deno.test("toSubscriptionRow: subscription, period end on the item or on the subscription", () => {
  const e = env({});
  const base = { id: "sub_1", status: "active", customer: "cus_1", cancel_at_period_end: true };
  assertEquals(
    toSubscriptionRow({ ...base, items: { data: [{ current_period_end: 1800000000, price: { id: "p", lookup_key: "ibd_annual" } }] } }, e),
    {
      plan: "annual",
      status: "active",
      current_period_end: new Date(1800000000 * 1000).toISOString(),
      cancel_at_period_end: true,
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      source: "stripe",
    },
  );
  const older = toSubscriptionRow({
    ...base,
    status: "unpaid",
    customer: { id: "cus_2" },
    cancel_at_period_end: false,
    current_period_end: 1700000000,
    items: { data: [{ price: { id: "p", lookup_key: "ibd_monthly" } }] },
  }, e);
  assertEquals(older?.status, "canceled");
  assertEquals(older?.stripe_customer_id, "cus_2");
  assertEquals(older?.current_period_end, new Date(1700000000 * 1000).toISOString());
  assertEquals(toSubscriptionRow({ ...base, items: { data: [{ price: { id: "p", lookup_key: "nope" } }] } }, e), null);
});

Deno.test("toSubscriptionRow: paid founders session only", () => {
  const e = env({});
  const session = { id: "cs_1", mode: "payment", payment_status: "paid", customer: "cus_9", metadata: { plan: "founders" } };
  assertEquals(toSubscriptionRow(session, e), {
    plan: "founders",
    status: "active",
    current_period_end: null,
    cancel_at_period_end: false,
    stripe_customer_id: "cus_9",
    stripe_subscription_id: null,
    source: "stripe",
  });
  assertEquals(toSubscriptionRow({ ...session, payment_status: "unpaid" }, e), null);
  assertEquals(toSubscriptionRow({ ...session, metadata: { plan: "monthly" } }, e), null);
  assertEquals(toSubscriptionRow({ ...session, mode: "subscription" }, e), null);
});

Deno.test("allowedOrigin: allowlist only, otherwise production", () => {
  const from = (origin?: string) =>
    allowedOrigin(new Request("https://x.test", { headers: origin ? { Origin: origin } : {} }));
  assertEquals(from("https://identitybydesign.app"), "https://identitybydesign.app");
  assertEquals(from("https://identity-by-design.lovable.app"), "https://identity-by-design.lovable.app");
  assertEquals(from("https://abc.lovableproject.com"), "https://abc.lovableproject.com");
  assertEquals(from("http://localhost:8080"), "http://localhost:8080");
  for (const bad of [undefined, "https://evil.com", "https://lovable.app.evil.com", "http://identitybydesign.app", "https://evil.com/?x=.lovable.app", "http://localhost.evil.com"]) {
    assertEquals(from(bad), "https://identitybydesign.app");
  }
});

Deno.test("cancelSubscriptionNow: already gone is fine, other failures throw", async () => {
  const stripe = (err?: unknown) => ({
    subscriptions: { cancel: (_id: string) => err ? Promise.reject(err) : Promise.resolve({}) },
  });
  await cancelSubscriptionNow(stripe(), "sub_1");
  await cancelSubscriptionNow(stripe({ code: "resource_missing", statusCode: 404 }), "sub_1");
  await assertRejects(() => cancelSubscriptionNow(stripe({ statusCode: 500, message: "boom" }), "sub_1"));
  await assertRejects(() => cancelSubscriptionNow(stripe(new Error("network down")), "sub_1"));
});
