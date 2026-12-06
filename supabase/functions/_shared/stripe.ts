// supabase/functions/_shared/stripe.ts
// Shared Stripe helpers for create-checkout, billing-portal, stripe-webhook and delete-account.
// - No key, price id or webhook secret is hardcoded: everything is read from Deno.env.
// - TEST-ONLY GUARD: a live key (sk_live_ / rk_live_) is refused unless STRIPE_ALLOW_LIVE === "true".
import Stripe from "npm:stripe@17.7.0";

export { Stripe };

export type Plan = "monthly" | "annual" | "founders";
export const PLANS: readonly Plan[] = ["monthly", "annual", "founders"];
export type SubStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "none";

export const PRICE_ENV: Record<Plan, string> = {
  monthly: "STRIPE_PRICE_MONTHLY",
  annual: "STRIPE_PRICE_ANNUAL",
  founders: "STRIPE_PRICE_FOUNDERS",
};
export const LOOKUP_KEYS: Record<Plan, string> = {
  monthly: "ibd_monthly",
  annual: "ibd_annual",
  founders: "ibd_founders",
};

export const DEFAULT_ORIGIN = "https://identitybydesign.app";
const ALLOWED_ORIGINS: RegExp[] = [
  /^https:\/\/identitybydesign\.app$/,
  /^https:\/\/([a-z0-9-]+\.)+lovable\.app$/,
  /^https:\/\/([a-z0-9-]+\.)+lovableproject\.com$/,
  /^http:\/\/localhost(:\d{1,5})?$/,
];

type Env = (name: string) => string | undefined;
const denoEnv: Env = (name) => Deno.env.get(name);

export function isPlan(value: unknown): value is Plan {
  return typeof value === "string" && (PLANS as readonly string[]).includes(value);
}

export type StripeConfigCode = "not_configured" | "live_mode_blocked";

export class StripeConfigError extends Error {
  code: StripeConfigCode;
  constructor(code: StripeConfigCode) {
    super(code);
    this.code = code;
  }
}

/** null when Stripe may be used, otherwise the reason it may not. Pure (env injected). */
export function stripeConfigProblem(env: Env = denoEnv): StripeConfigCode | null {
  const key = (env("STRIPE_SECRET_KEY") ?? "").trim();
  if (!key) return "not_configured";
  if ((key.startsWith("sk_live_") || key.startsWith("rk_live_")) && env("STRIPE_ALLOW_LIVE") !== "true") {
    return "live_mode_blocked";
  }
  return null;
}

/** The Stripe client, or throws StripeConfigError (not_configured / live_mode_blocked). */
export function getStripe(env: Env = denoEnv): Stripe {
  const problem = stripeConfigProblem(env);
  if (problem) throw new StripeConfigError(problem);
  return new Stripe(env("STRIPE_SECRET_KEY")!.trim(), {
    httpClient: Stripe.createFetchHttpClient(),
  });
}

/** Request origin when it is on the allowlist, otherwise the production origin. */
export function allowedOrigin(req: Request): string {
  const origin = (req.headers.get("Origin") ?? "").trim();
  return ALLOWED_ORIGINS.some((re) => re.test(origin)) ? origin : DEFAULT_ORIGIN;
}

interface PriceLister {
  prices: {
    list(params: { lookup_keys: string[]; active: boolean; limit: number }): Promise<{ data: { id: string }[] }>;
  };
}

/** Price id for a plan: env id first, otherwise the active price with the plan's lookup_key. */
export async function resolvePriceId(stripe: PriceLister, plan: Plan, env: Env = denoEnv): Promise<string> {
  const configured = (env(PRICE_ENV[plan]) ?? "").trim();
  if (configured) return configured;
  const found = await stripe.prices.list({ lookup_keys: [LOOKUP_KEYS[plan]], active: true, limit: 1 });
  const id = found.data[0]?.id;
  if (!id) throw new Error(`no active price for lookup_key ${LOOKUP_KEYS[plan]}`);
  return id;
}

export interface PriceLike {
  id?: string | null;
  lookup_key?: string | null;
}

/** Plan for a Stripe price: env ids first, then lookup_key. null when the price is not ours. */
export function planFromPrice(price: PriceLike | null | undefined, env: Env = denoEnv): Plan | null {
  if (!price) return null;
  for (const plan of PLANS) {
    const configured = (env(PRICE_ENV[plan]) ?? "").trim();
    if (configured && price.id === configured) return plan;
  }
  for (const plan of PLANS) {
    if (price.lookup_key && price.lookup_key === LOOKUP_KEYS[plan]) return plan;
  }
  return null;
}

/** Stripe subscription status -> subscriptions.status. */
export function mapStripeStatus(status: string | null | undefined): SubStatus {
  switch (status) {
    case "active":
    case "trialing":
    case "past_due":
      return status;
    case "incomplete":
      return "incomplete";
    case "canceled":
    case "unpaid":
    case "incomplete_expired":
      return "canceled";
    default:
      // paused or anything new: never grants access.
      return "canceled";
  }
}

export function idOf(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string") {
    return (value as { id: string }).id;
  }
  return null;
}

export interface SubscriptionLike {
  id: string;
  status: string;
  customer?: unknown;
  cancel_at_period_end?: boolean | null;
  current_period_end?: number | null;
  metadata?: Record<string, string> | null;
  items?: { data?: { current_period_end?: number | null; price?: PriceLike | null }[] } | null;
}

export interface CheckoutSessionLike {
  id?: string;
  mode?: string | null;
  payment_status?: string | null;
  customer?: unknown;
  subscription?: unknown;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
}

/** Columns of public.subscriptions written from Stripe (user_id is added by the writer). */
export interface SubscriptionRowPatch {
  plan: Plan;
  status: SubStatus;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  stripe_customer_id: string | null;
  stripe_subscription_id?: string | null;
  source: "stripe";
}

function isSubscription(obj: SubscriptionLike | CheckoutSessionLike): obj is SubscriptionLike {
  return "items" in obj || (typeof obj.id === "string" && obj.id.startsWith("sub_"));
}

/**
 * Pure mapping: a Stripe subscription, or a paid one-time founders checkout session,
 * to the subscriptions row it implies. null when it implies no row (unknown price,
 * unpaid or non-founders one-time session, subscription-mode session).
 */
export function toSubscriptionRow(
  obj: SubscriptionLike | CheckoutSessionLike,
  env: Env = denoEnv,
): SubscriptionRowPatch | null {
  if (isSubscription(obj)) {
    const item = obj.items?.data?.[0];
    const plan = planFromPrice(item?.price, env);
    if (!plan) return null;
    // Newer API versions carry the period end on the item, older ones on the subscription.
    const end = item?.current_period_end ?? obj.current_period_end ?? null;
    return {
      plan,
      status: mapStripeStatus(obj.status),
      current_period_end: typeof end === "number" ? new Date(end * 1000).toISOString() : null,
      cancel_at_period_end: obj.cancel_at_period_end === true,
      stripe_customer_id: idOf(obj.customer),
      stripe_subscription_id: obj.id,
      source: "stripe",
    };
  }
  if (obj.mode === "payment" && obj.payment_status === "paid" && obj.metadata?.plan === "founders") {
    return {
      plan: "founders",
      status: "active",
      current_period_end: null,
      cancel_at_period_end: false,
      stripe_customer_id: idOf(obj.customer),
      // Founders is a one-time payment: drop any old subscription id so a late event
      // for that old subscription can no longer match this row.
      stripe_subscription_id: null,
      source: "stripe",
    };
  }
  return null;
}

interface SubscriptionCanceller {
  subscriptions: { cancel(id: string): Promise<unknown> };
}

/**
 * Cancel a subscription immediately. Resolves when it is canceled now or was already
 * canceled / no longer exists; throws for every other failure.
 */
export async function cancelSubscriptionNow(stripe: SubscriptionCanceller, subscriptionId: string): Promise<void> {
  try {
    await stripe.subscriptions.cancel(subscriptionId);
  } catch (err) {
    const e = err as { code?: string; statusCode?: number; message?: string };
    const gone = e?.code === "resource_missing" || e?.statusCode === 404 ||
      /already (been )?cancell?ed|No such subscription/i.test(e?.message ?? "");
    if (!gone) throw err;
  }
}
