// supabase/functions/stripe-webhook/handler.ts
// The webhook logic, with the Stripe client and the database writer injected so it can be
// tested without a network. index.ts wires the real ones.
import {
  idOf,
  type CheckoutSessionLike,
  type SubscriptionLike,
  type SubscriptionRowPatch,
  toSubscriptionRow,
} from "../_shared/stripe.ts";

export interface SubRow {
  user_id: string;
  plan: string;
  status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  source: string;
}

export interface WebhookDb {
  /** Insert the event id. false when it was already there (duplicate delivery). */
  claimEvent(eventId: string, type: string): Promise<boolean>;
  releaseEvent(eventId: string): Promise<void>;
  getByUser(userId: string): Promise<SubRow | null>;
  getByCustomer(customerId: string): Promise<SubRow | null>;
  getBySubscription(subscriptionId: string): Promise<SubRow | null>;
  /** Update the user's row, or insert a neutral one with the patch. false when the user does not exist. */
  saveForUser(userId: string, patch: Partial<SubscriptionRowPatch>): Promise<boolean>;
  /** Update only the row whose stripe_subscription_id matches. */
  updateBySubscription(subscriptionId: string, patch: Partial<SubscriptionRowPatch>): Promise<void>;
}

// deno-lint-ignore no-explicit-any
type AnyObj = any;

export interface StripeLike {
  webhooks: {
    constructEventAsync(
      payload: string,
      header: string,
      secret: string,
      tolerance?: number,
      cryptoProvider?: AnyObj,
    ): Promise<AnyObj>;
  };
  subscriptions: { retrieve(id: string): Promise<AnyObj> };
}

export interface WebhookDeps {
  stripe: StripeLike;
  webhookSecret: string;
  cryptoProvider: AnyObj;
  db: WebhookDb;
  env?: (name: string) => string | undefined;
}

/** The exact events this handler acts on. Subscribe the Stripe endpoint to these. */
export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTITLED = new Set(["active", "trialing"]);
const DUNNABLE = new Set(["active", "trialing", "past_due"]);

const headers = { "Content-Type": "application/json" };
function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function asUid(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

/** metadata.supabase_uid, then client_reference_id, then the row matching the Stripe customer. */
async function resolveUser(
  db: WebhookDb,
  hints: { metadataUid?: unknown; clientReferenceId?: unknown; customerId?: string | null },
): Promise<string | null> {
  const direct = asUid(hints.metadataUid) ?? asUid(hints.clientReferenceId);
  if (direct) return direct;
  if (hints.customerId) return (await db.getByCustomer(hints.customerId))?.user_id ?? null;
  return null;
}

type Outcome = "handled" | "ignored" | "unknown_user";

async function applySubscription(deps: WebhookDeps, sub: SubscriptionLike, uidHint?: string | null): Promise<Outcome> {
  const patch = toSubscriptionRow(sub, deps.env);
  if (!patch) {
    console.warn("stripe-webhook: subscription with an unknown price ignored", sub.id);
    return "ignored";
  }
  const uid = uidHint ?? await resolveUser(deps.db, {
    metadataUid: sub.metadata?.supabase_uid,
    customerId: patch.stripe_customer_id,
  });
  if (!uid) return "unknown_user";

  // Never let an event about a DIFFERENT, non-active subscription overwrite a row that
  // currently grants access. This covers active founders rows (any source, including
  // 'legacy_promo') and late events for an old subscription after a new one started.
  const existing = await deps.db.getByUser(uid);
  if (
    existing && existing.plan !== "free" && ENTITLED.has(existing.status) &&
    existing.stripe_subscription_id !== sub.id && !ENTITLED.has(patch.status)
  ) {
    return "ignored";
  }
  return (await deps.db.saveForUser(uid, patch)) ? "handled" : "unknown_user";
}

async function onCheckoutCompleted(deps: WebhookDeps, session: CheckoutSessionLike): Promise<Outcome> {
  const customerId = idOf(session.customer);
  const uid = await resolveUser(deps.db, {
    metadataUid: session.metadata?.supabase_uid,
    clientReferenceId: session.client_reference_id,
    customerId,
  });
  if (!uid) return "unknown_user";

  if (session.mode === "subscription") {
    const subscriptionId = idOf(session.subscription);
    if (!subscriptionId) return "ignored";
    // Both Stripe ids are stored together with plan and status, in one write, by applySubscription.
    const sub = await deps.stripe.subscriptions.retrieve(subscriptionId);
    return applySubscription(deps, sub, uid);
  }

  const patch = toSubscriptionRow(session, deps.env);
  if (!patch) return "ignored"; // unpaid, or not a founders payment
  return (await deps.db.saveForUser(uid, patch)) ? "handled" : "unknown_user";
}

function invoiceSubscriptionId(invoice: AnyObj): string | null {
  return idOf(invoice?.subscription) ?? idOf(invoice?.parent?.subscription_details?.subscription);
}

async function onChargeRefunded(deps: WebhookDeps, charge: AnyObj): Promise<Outcome> {
  const fully = charge?.refunded === true ||
    (typeof charge?.amount === "number" && charge.amount > 0 && charge.amount_refunded >= charge.amount);
  if (!fully || charge?.metadata?.plan !== "founders") return "ignored";
  const uid = await resolveUser(deps.db, {
    metadataUid: charge.metadata?.supabase_uid,
    customerId: idOf(charge.customer),
  });
  if (!uid) return "unknown_user";
  const row = await deps.db.getByUser(uid);
  if (!row || row.plan !== "founders") return "ignored";
  return (await deps.db.saveForUser(uid, { status: "canceled" })) ? "handled" : "unknown_user";
}

async function processEvent(deps: WebhookDeps, event: AnyObj): Promise<Outcome> {
  const obj = event.data?.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": // delayed payment methods
      return onCheckoutCompleted(deps, obj);
    case "customer.subscription.created":
    case "customer.subscription.updated":
      return applySubscription(deps, obj);
    case "customer.subscription.deleted":
      await deps.db.updateBySubscription(obj.id, { status: "canceled" });
      return "handled";
    case "invoice.paid": {
      const subscriptionId = invoiceSubscriptionId(obj);
      if (!subscriptionId) return "ignored";
      return applySubscription(deps, await deps.stripe.subscriptions.retrieve(subscriptionId));
    }
    case "invoice.payment_failed": {
      const subscriptionId = invoiceSubscriptionId(obj);
      if (!subscriptionId) return "ignored";
      // Only a subscription that was already running goes past_due (the database applies
      // the 7 day grace). A first payment that never succeeded stays as it is.
      const row = await deps.db.getBySubscription(subscriptionId);
      if (!row || !DUNNABLE.has(row.status)) return "ignored";
      await deps.db.updateBySubscription(subscriptionId, { status: "past_due" });
      return "handled";
    }
    case "charge.refunded":
      return onChargeRefunded(deps, obj);
    default:
      return "ignored";
  }
}

export async function handleStripeWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  // The Stripe signature IS the auth. It is checked against the RAW body.
  const signature = req.headers.get("Stripe-Signature");
  const raw = await req.text();
  if (!signature) return reply({ error: "invalid_signature" }, 400);
  let event: AnyObj;
  try {
    event = await deps.stripe.webhooks.constructEventAsync(
      raw,
      signature,
      deps.webhookSecret,
      undefined,
      deps.cryptoProvider,
    );
  } catch (_err) {
    return reply({ error: "invalid_signature" }, 400);
  }

  let claimed = false;
  try {
    claimed = await deps.db.claimEvent(event.id, event.type);
    if (!claimed) return reply({ received: true, duplicate: true });
    const outcome = await processEvent(deps, event);
    if (outcome === "unknown_user") console.warn("stripe-webhook: no user for event", event.id, event.type);
    return reply({ received: true, outcome });
  } catch (err) {
    console.error("stripe-webhook: processing failed", event.id, event.type, err);
    // Forget the event so Stripe's retry is processed again.
    if (claimed) await deps.db.releaseEvent(event.id).catch((e) => console.error("release failed", e));
    return reply({ error: "processing_failed" }, 500);
  }
}
