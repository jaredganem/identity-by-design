# Strings for copy

New user-facing strings added with the Account screen and server-side paid access.
All are short neutral placeholders for the copy team to replace.

| File | Component | String |
| --- | --- | --- |
| src/components/HeroSection.tsx | HeroSection (signed-out link) | Sign in |
| src/components/AccountLink.tsx | AccountLink (signed out) | Sign in |
| src/components/AccountLink.tsx | AccountLink (signed in) | Account |
| src/pages/Account.tsx | Account (loading state) | Loading |
| src/pages/Account.tsx | Account (page title) | Account |
| src/pages/Account.tsx | Account (link to home) | Back |
| src/pages/Account.tsx | Account (email label) | Signed in as |
| src/pages/Account.tsx | Account (plan section title) | Current plan |
| src/pages/Account.tsx | PlanRows (row label) | Plan |
| src/pages/Account.tsx | PlanRows (row label) | Access |
| src/pages/Account.tsx | PlanRows (row label) | Status |
| src/pages/Account.tsx | PlanRows (row label) | Renews on |
| src/pages/Account.tsx | PlanRows (row label) | Ends on |
| src/pages/Account.tsx | PlanRows (row label) | Source |
| src/pages/Account.tsx | PlanRows (plan value) | Free |
| src/pages/Account.tsx | PlanRows (plan value) | Monthly |
| src/pages/Account.tsx | PlanRows (plan value) | Annual |
| src/pages/Account.tsx | PlanRows (plan value) | Founders |
| src/pages/Account.tsx | PlanRows (access value, existing tier names reused) | Free / Pro / Elite |
| src/pages/Account.tsx | PlanRows (status value) | Active |
| src/pages/Account.tsx | PlanRows (status value) | Trialing |
| src/pages/Account.tsx | PlanRows (status value) | Past due |
| src/pages/Account.tsx | PlanRows (status value) | Canceled |
| src/pages/Account.tsx | PlanRows (status value) | Incomplete |
| src/pages/Account.tsx | PlanRows (status and source value) | None |
| src/pages/Account.tsx | PlanRows (source value) | Promo |
| src/pages/Account.tsx | PlanRows (source value) | Stripe |
| src/pages/Account.tsx | PlanRows (source value) | Subscription |
| src/pages/Account.tsx | PlanRows (source value) | Purchase |
| src/pages/Account.tsx | PlanRows (source value) | Admin |
| src/pages/Account.tsx | Account (button) | Manage subscription |
| src/pages/Account.tsx | Account (manage panel button, shown when a billing account exists) | Manage billing |
| src/pages/Account.tsx | Account (manage panel note, no billing account) | No billing account yet |
| src/pages/Account.tsx | Account (delete dialog note, active subscription) | Deleting your account cancels your subscription first. |
| src/pages/Account.tsx | Account (button, review: Jordan and CMO) | Sign out on all devices |
| src/pages/Account.tsx | Account (button) | Delete account |
| src/pages/Account.tsx | Account (delete dialog title) | Delete account? |
| src/pages/Account.tsx | Account (delete dialog body) | This permanently removes your account, your saved recordings, your plan and promo records, and your sign-up details. This cannot be undone. |
| src/pages/Account.tsx | Account (delete dialog field label) | Type DELETE to confirm |
| src/pages/Account.tsx | Account (delete dialog button) | Cancel |
| src/pages/Account.tsx | Account (delete dialog button) | Delete my account |
| src/pages/Account.tsx | Account (toast) | Account deleted |
| src/pages/Account.tsx | Account (toast) | Could not delete account |
| src/pages/Account.tsx | Account (toast title, subscription cancel failed) | Your subscription could not be canceled |
| src/pages/Account.tsx | Account (toast description, subscription cancel failed) | Cancel it in Manage billing, then delete your account |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (label, no paid plan or loading) | Plan |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (headline while loading) | Checking your plan |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (subtitle while loading) | One moment |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (headline, no paid plan) | No paid plan found |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (subtitle, no paid plan) | Current plan: Free |
| src/pages/PaymentSuccess.tsx | PaymentSuccess (button, loading or no paid plan) | Back to home |
| src/lib/checkout.ts | startCheckout (toast, generic failure) | Could not start checkout |
| src/lib/checkout.ts | startCheckout (toast, already on a paid plan) | You already have a paid plan |
| src/lib/checkout.ts | startCheckout (toast, payments not connected) | Checkout is not available yet |
| src/lib/checkout.ts | openBillingPortal (toast, generic failure) | Could not open billing |
| src/lib/checkout.ts | openBillingPortal (toast, no billing account) | No billing account found |
| src/lib/checkout.ts | openBillingPortal (toast, payments not connected) | Billing is not available yet |
| src/lib/uploadGuard.ts | UPLOAD_REJECT_TEXT (toast) | File type not supported |
| src/lib/uploadGuard.ts | UPLOAD_REJECT_TEXT (toast) | File is too large (max 20 MB) |
| src/components/FreeLimitPrompt.tsx | FreeLimitPrompt (feature name passed to the existing upgrade prompt) | More recordings |
| src/pages/Pricing.tsx | Pricing (Monthly button, shown only when the checkout switch is on) | Get Monthly |
| src/pages/Pricing.tsx | Pricing (Yearly button, shown only when the checkout switch is on) | Get Yearly |
| src/pages/Pricing.tsx | Pricing (Founders button, shown only when the checkout switch is on) | Get Founders |
