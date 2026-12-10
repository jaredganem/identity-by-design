- Tier/promo entitlements are computed only server-side (get_my_entitlement); AI edge functions guard with _shared/auth.ts requireUser — localStorage never grants access.

- Authentication emails use the scaffolded managed auth-email-hook and React Email templates; do not add queues because the platform owns delivery.

- Paid access has ONE switch: app_config.enforce_tiers, read from the server entitlement (use-tier / entitlements.ts); never add a client constant or localStorage flag for it, because the server is the only source of truth.
- Gated edge functions call requireUser(req, { minTier, fn }) from _shared/auth.ts and nothing else; daily AI caps live in app_config and are always enforced there, so limits stay in one place.
- public.subscriptions and public.ai_usage are written only by the service role or SECURITY DEFINER functions; never add client write policies, because plan state must not be forgeable.
- Stripe code goes through supabase/functions/_shared/stripe.ts (getStripe guard, resolvePriceId, planFromPrice, toSubscriptionRow): keys and price ids come only from Deno.env, and live keys are refused unless STRIPE_ALLOW_LIVE is "true", so test and live can never be mixed by accident.
- stripe-webhook logic lives in handler.ts with the Stripe client and db writer injected; index.ts only wires them, so the handler stays testable without a network (run Deno tests with DENO_NO_PACKAGE_JSON=1).
- Stripe webhook events handled (HANDLED_EVENTS in handler.ts is the source; keep this list and the Stripe endpoint subscription in step): checkout.session.completed, checkout.session.async_payment_succeeded, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid, invoice.payment_failed, charge.refunded.
- Every new user-facing string is a short neutral placeholder and is listed in docs/strings-for-copy.md (file, component, string), because the copy team replaces them.
- The recordings bucket limits (size, audio types) are set with the storage bucket tool, not a migration, so they must be re-applied on any other backend; src/lib/uploadGuard.ts mirrors them.
- Backend tests live in supabase/tests: structure.sql (psql, read-only) and backend_tests.py (real JWTs, local backend only, restores app_config).
- Checkout availability is CHECKOUT_ENABLED, kept as two copies that must match (src/lib/checkoutSwitch.ts and supabase/functions/_shared/checkoutSwitch.ts, no DB flag or secret): buy buttons render through src/components/CheckoutButton.tsx and create-checkout/handler.ts refuses with 503 checkout_disabled before requireUser or Stripe, so a direct call can never create a session while it is off.
- Terms and Privacy are verbatim documents in src/content/*.md rendered by src/components/LegalDocument.tsx; never reword them or hide a [PLACEHOLDER], because the owner supplies the legal copy.
