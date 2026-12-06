- Tier/promo entitlements are computed only server-side (get_my_entitlement); AI edge functions guard with _shared/auth.ts requireUser — localStorage never grants access.

- Authentication emails use the scaffolded managed auth-email-hook and React Email templates; do not add queues because the platform owns delivery.

- Paid access has ONE switch: app_config.enforce_tiers, read from the server entitlement (use-tier / entitlements.ts); never add a client constant or localStorage flag for it, because the server is the only source of truth.
- Gated edge functions call requireUser(req, { minTier, fn }) from _shared/auth.ts and nothing else; daily AI caps live in app_config and are always enforced there, so limits stay in one place.
- public.subscriptions and public.ai_usage are written only by the service role or SECURITY DEFINER functions; never add client write policies, because plan state must not be forgeable.
- Checkout and billing portal are stubs marked TODO(stripe-checkout), TODO(stripe-portal), TODO(stripe); Stripe is not connected and no Stripe secret exists.
- Every new user-facing string is a short neutral placeholder and is listed in docs/strings-for-copy.md (file, component, string), because the copy team replaces them.
- The recordings bucket limits (size, audio types) are set with the storage bucket tool, not a migration, so they must be re-applied on any other backend; src/lib/uploadGuard.ts mirrors them.
- Backend tests live in supabase/tests: structure.sql (psql, read-only) and backend_tests.py (real JWTs, local backend only, restores app_config).
