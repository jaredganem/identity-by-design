// deno test --allow-env --allow-net --allow-read supabase/functions/stripe-webhook/handler_test.ts
// No network: the real Stripe SDK only signs and verifies; the database is an in-memory fake.
import { assertEquals } from "jsr:@std/assert@1";
import { Stripe, type SubscriptionRowPatch } from "../_shared/stripe.ts";
import { handleStripeWebhook, type SubRow, type WebhookDb, type WebhookDeps } from "./handler.ts";

const SECRET = "whsec_test_fixture_secret";
const UID = "11111111-1111-4111-8111-111111111111";
const UID2 = "22222222-2222-4222-8222-222222222222";
const sdk = new Stripe("sk_test_fixture", { httpClient: Stripe.createFetchHttpClient() });
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const env = () => undefined;

type Row = SubRow & { current_period_end?: string | null; cancel_at_period_end?: boolean };

function fakeDb(rows: Row[] = [], knownUsers: string[] = [UID, UID2]) {
  const events = new Set<string>();
  const state = { rows, events, writes: 0, failNextSave: false };
  const db: WebhookDb = {
    claimEvent: (id) => {
      if (events.has(id)) return Promise.resolve(false);
      events.add(id);
      return Promise.resolve(true);
    },
    releaseEvent: (id) => {
      events.delete(id);
      return Promise.resolve();
    },
    getByUser: (uid) => Promise.resolve(rows.find((r) => r.user_id === uid) ?? null),
    getByCustomer: (cid) => Promise.resolve(rows.find((r) => r.stripe_customer_id === cid) ?? null),
    getBySubscription: (sid) => Promise.resolve(rows.find((r) => r.stripe_subscription_id === sid) ?? null),
    saveForUser: (uid, patch: Partial<SubscriptionRowPatch>) => {
      if (state.failNextSave) {
        state.failNextSave = false;
        return Promise.reject(new Error("db down"));
      }
      if (!knownUsers.includes(uid)) return Promise.resolve(false);
      state.writes++;
      const row = rows.find((r) => r.user_id === uid);
      if (row) Object.assign(row, patch);
      else {
        rows.push({
          user_id: uid, plan: "free", status: "none", source: "stripe",
          stripe_customer_id: null, stripe_subscription_id: null, ...patch,
        });
      }
      return Promise.resolve(true);
    },
    updateBySubscription: (sid, patch) => {
      const row = rows.find((r) => r.stripe_subscription_id === sid);
      if (row) {
        state.writes++;
        Object.assign(row, patch);
      }
      return Promise.resolve();
    },
  };
  return { db, state };
}

function subscription(over: Record<string, unknown> = {}) {
  return {
    id: "sub_1",
    object: "subscription",
    status: "active",
    customer: "cus_1",
    cancel_at_period_end: false,
    metadata: { supabase_uid: UID, plan: "monthly" },
    items: { data: [{ current_period_end: 1800000000, price: { id: "price_1", lookup_key: "ibd_monthly" } }] },
    ...over,
  };
}

let seq = 0;
function event(type: string, object: unknown, id = `evt_${++seq}`) {
  return JSON.stringify({ id, object: "event", type, data: { object } });
}

async function send(
  payload: string,
  db: WebhookDb,
  opts: { secret?: string; body?: string; header?: string | null; retrieve?: (id: string) => Promise<unknown> } = {},
) {
  const header = opts.header === undefined
    ? await sdk.webhooks.generateTestHeaderStringAsync({ payload, secret: opts.secret ?? SECRET, cryptoProvider })
    : opts.header;
  const deps: WebhookDeps = {
    stripe: {
      webhooks: sdk.webhooks,
      subscriptions: { retrieve: opts.retrieve ?? (() => Promise.reject(new Error("unexpected retrieve"))) },
    },
    webhookSecret: SECRET,
    cryptoProvider,
    db,
    env,
  };
  const req = new Request("https://x.test/functions/v1/stripe-webhook", {
    method: "POST",
    headers: header ? { "Stripe-Signature": header } : {},
    body: opts.body ?? payload,
  });
  return handleStripeWebhook(req, deps);
}

Deno.test("a payload signed with the fixture secret verifies and is applied", async () => {
  const { db, state } = fakeDb();
  const res = await send(event("customer.subscription.created", subscription()), db);
  assertEquals(res.status, 200);
  assertEquals(state.rows[0], {
    user_id: UID,
    plan: "monthly",
    status: "active",
    current_period_end: new Date(1800000000 * 1000).toISOString(),
    cancel_at_period_end: false,
    stripe_customer_id: "cus_1",
    stripe_subscription_id: "sub_1",
    source: "stripe",
  });
});

Deno.test("tampered body, wrong secret and missing signature are rejected with 400 and no writes", async () => {
  const { db, state } = fakeDb();
  const payload = event("customer.subscription.created", subscription());
  const tampered = await send(payload, db, { body: payload.replace("ibd_monthly", "ibd_annual") });
  assertEquals(tampered.status, 400);
  const wrongSecret = await send(payload, db, { secret: "whsec_someone_else" });
  assertEquals(wrongSecret.status, 400);
  const missing = await send(payload, db, { header: null });
  assertEquals(missing.status, 400);
  const garbage = await send(payload, db, { header: "t=1,v1=deadbeef" });
  assertEquals(garbage.status, 400);
  assertEquals(state.rows.length, 0);
  assertEquals(state.events.size, 0);
  assertEquals(state.writes, 0);
});

Deno.test("idempotency: the same event id is applied once", async () => {
  const { db, state } = fakeDb();
  const payload = event("customer.subscription.created", subscription(), "evt_dup");
  assertEquals((await send(payload, db)).status, 200);
  const again = await send(payload, db);
  assertEquals(again.status, 200);
  assertEquals((await again.json()).duplicate, true);
  assertEquals(state.writes, 1);
});

Deno.test("a processing failure returns 500 and forgets the event so the retry is processed", async () => {
  const { db, state } = fakeDb();
  const payload = event("customer.subscription.created", subscription(), "evt_retry");
  state.failNextSave = true;
  assertEquals((await send(payload, db)).status, 500);
  assertEquals(state.events.has("evt_retry"), false);
  assertEquals((await send(payload, db)).status, 200);
  assertEquals(state.rows[0].status, "active");
});

Deno.test("checkout.session.completed (subscription) retrieves the subscription and stores both ids", async () => {
  const { db, state } = fakeDb();
  const session = { id: "cs_1", mode: "subscription", customer: "cus_1", subscription: "sub_1", client_reference_id: UID, metadata: {} };
  const res = await send(event("checkout.session.completed", session), db, {
    retrieve: (id) => Promise.resolve(subscription({ id, metadata: {}, status: "trialing" })),
  });
  assertEquals(res.status, 200);
  assertEquals(state.rows[0].stripe_customer_id, "cus_1");
  assertEquals(state.rows[0].stripe_subscription_id, "sub_1");
  assertEquals(state.rows[0].status, "trialing");
  assertEquals(state.rows[0].plan, "monthly");
});

Deno.test("checkout.session.completed (payment, paid, founders) grants founders; unpaid does not", async () => {
  const { db, state } = fakeDb();
  const session = { id: "cs_2", mode: "payment", payment_status: "unpaid", customer: "cus_f", client_reference_id: UID, metadata: { supabase_uid: UID, plan: "founders" } };
  assertEquals((await send(event("checkout.session.completed", session), db)).status, 200);
  assertEquals(state.rows.length, 0);
  assertEquals((await send(event("checkout.session.completed", { ...session, payment_status: "paid" }), db)).status, 200);
  assertEquals(state.rows[0].plan, "founders");
  assertEquals(state.rows[0].status, "active");
  assertEquals(state.rows[0].current_period_end, null);
  assertEquals(state.rows[0].stripe_customer_id, "cus_f");
  assertEquals(state.rows[0].source, "stripe");
});

Deno.test("founders bought after a canceled monthly survives late events for the old subscription", async () => {
  const { db, state } = fakeDb([
    { user_id: UID, plan: "monthly", status: "canceled", source: "stripe", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_old" },
  ]);
  const session = { id: "cs_f", mode: "payment", payment_status: "paid", customer: "cus_1", client_reference_id: UID, metadata: { supabase_uid: UID, plan: "founders" } };
  assertEquals((await send(event("checkout.session.completed", session), db)).status, 200);
  assertEquals(state.rows[0].plan, "founders");
  assertEquals(state.rows[0].stripe_subscription_id, null);

  const late = subscription({ id: "sub_old", status: "canceled" });
  assertEquals((await send(event("customer.subscription.deleted", late), db)).status, 200);
  assertEquals((await send(event("invoice.payment_failed", { id: "in_old", subscription: "sub_old" }), db)).status, 200);
  assertEquals(state.rows[0].plan, "founders");
  assertEquals(state.rows[0].status, "active");
});

Deno.test("checkout.session.async_payment_succeeded is handled like checkout.session.completed", async () => {
  const { db, state } = fakeDb();
  const session = { id: "cs_async", mode: "payment", payment_status: "paid", customer: "cus_a", client_reference_id: UID, metadata: { supabase_uid: UID, plan: "founders" } };
  const res = await send(event("checkout.session.async_payment_succeeded", session), db);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).outcome, "handled");
  assertEquals(state.rows[0].plan, "founders");
  assertEquals(state.rows[0].status, "active");
  assertEquals(state.rows[0].stripe_customer_id, "cus_a");
});

Deno.test("user falls back to the row matching the Stripe customer; unknown user is 200 with no write", async () => {
  const { db, state } = fakeDb([
    { user_id: UID2, plan: "free", status: "none", source: "stripe", stripe_customer_id: "cus_known", stripe_subscription_id: null },
  ]);
  const known = subscription({ customer: "cus_known", metadata: {} });
  assertEquals((await send(event("customer.subscription.updated", known), db)).status, 200);
  assertEquals(state.rows[0].plan, "monthly");
  const before = state.writes;
  const unknown = subscription({ id: "sub_x", customer: "cus_nobody", metadata: { supabase_uid: "not-a-uuid" } });
  assertEquals((await send(event("customer.subscription.updated", unknown), db)).status, 200);
  assertEquals(state.writes, before);
});

Deno.test("a deleted account (no such user) is 200, not a retry loop", async () => {
  const { db, state } = fakeDb([], []);
  assertEquals((await send(event("customer.subscription.updated", subscription()), db)).status, 200);
  assertEquals(state.rows.length, 0);
});

Deno.test("customer.subscription.deleted cancels only the matching subscription", async () => {
  const { db, state } = fakeDb([
    { user_id: UID, plan: "monthly", status: "active", source: "stripe", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
    { user_id: UID2, plan: "annual", status: "active", source: "stripe", stripe_customer_id: "cus_2", stripe_subscription_id: "sub_2" },
  ]);
  assertEquals((await send(event("customer.subscription.deleted", subscription({ status: "canceled" })), db)).status, 200);
  assertEquals(state.rows[0].status, "canceled");
  assertEquals(state.rows[1].status, "active");
});

Deno.test("invoice.paid refreshes from the subscription; invoice.payment_failed sets past_due", async () => {
  const { db, state } = fakeDb([
    { user_id: UID, plan: "monthly", status: "past_due", source: "stripe", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
  ]);
  const paid = await send(event("invoice.paid", { id: "in_1", subscription: "sub_1" }), db, {
    retrieve: () => Promise.resolve(subscription({ items: { data: [{ current_period_end: 1900000000, price: { lookup_key: "ibd_monthly" } }] } })),
  });
  assertEquals(paid.status, 200);
  assertEquals(state.rows[0].status, "active");
  assertEquals(state.rows[0].current_period_end, new Date(1900000000 * 1000).toISOString());
  // newer API shape: the subscription id sits under parent.subscription_details
  const failed = await send(
    event("invoice.payment_failed", { id: "in_2", parent: { subscription_details: { subscription: "sub_1" } } }),
    db,
  );
  assertEquals(failed.status, 200);
  assertEquals(state.rows[0].status, "past_due");
});

Deno.test("invoice.payment_failed never turns an incomplete first payment into past_due", async () => {
  const { db, state } = fakeDb([
    { user_id: UID, plan: "monthly", status: "incomplete", source: "stripe", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
  ]);
  assertEquals((await send(event("invoice.payment_failed", { id: "in_3", subscription: "sub_1" }), db)).status, 200);
  assertEquals(state.rows[0].status, "incomplete");
});

Deno.test("charge.refunded: full founders refund cancels; partial or non-founders is ignored", async () => {
  const founders = (): Row[] => [
    { user_id: UID, plan: "founders", status: "active", source: "stripe", stripe_customer_id: "cus_f", stripe_subscription_id: null },
  ];
  const charge = { id: "ch_1", customer: "cus_f", amount: 14900, amount_refunded: 14900, refunded: true, metadata: { supabase_uid: UID, plan: "founders" } };

  const full = fakeDb(founders());
  assertEquals((await send(event("charge.refunded", charge), full.db)).status, 200);
  assertEquals(full.state.rows[0].status, "canceled");

  const partial = fakeDb(founders());
  await send(event("charge.refunded", { ...charge, amount_refunded: 5000, refunded: false }), partial.db);
  assertEquals(partial.state.rows[0].status, "active");

  const other = fakeDb(founders());
  await send(event("charge.refunded", { ...charge, metadata: { supabase_uid: UID, plan: "monthly" } }), other.db);
  assertEquals(other.state.rows[0].status, "active");
});

Deno.test("an active founders row (stripe or legacy_promo) survives events for another, non-active subscription", async () => {
  for (const source of ["stripe", "legacy_promo"]) {
    const { db, state } = fakeDb([
      { user_id: UID, plan: "founders", status: "active", source, stripe_customer_id: "cus_1", stripe_subscription_id: null },
    ]);
    for (const status of ["canceled", "incomplete", "past_due", "unpaid", "incomplete_expired"]) {
      const res = await send(event("customer.subscription.updated", subscription({ id: "sub_old", status })), db);
      assertEquals(res.status, 200);
    }
    await send(event("customer.subscription.deleted", subscription({ id: "sub_old", status: "canceled" })), db);
    assertEquals(state.rows[0], {
      user_id: UID, plan: "founders", status: "active", source, stripe_customer_id: "cus_1", stripe_subscription_id: null,
    });
    assertEquals(state.writes, 0);
  }
});

Deno.test("unhandled event types are 200 and ignored", async () => {
  const { db, state } = fakeDb();
  const res = await send(event("customer.created", { id: "cus_1" }), db);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).outcome, "ignored");
  assertEquals(state.writes, 0);
});
