- Tier/promo entitlements are computed only server-side (get_my_entitlement); AI edge functions guard with _shared/auth.ts requireUser — localStorage never grants access.

- Authentication emails use the scaffolded managed auth-email-hook and React Email templates; do not add queues because the platform owns delivery.
