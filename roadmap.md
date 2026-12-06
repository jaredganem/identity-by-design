# Roadmap
- [x] Security fix (draft only): remove silent-auth, server-side promo/entitlements, AI function auth guard, password reset + 10-char passwords
- [x] Draft only: Account screen (sign out, manage subscription placeholder, delete account) and server-side paid access behind enforce_tiers
- [ ] Stripe: checkout, customer portal, webhook, cancel-before-delete (waits on a decision to connect Stripe; marked TODO(stripe-*) in code)
- [ ] Recordings bucket limits (20 MB, audio only) must be re-applied on the live app after the draft is accepted (not carried by the data change)

