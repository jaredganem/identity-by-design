# Backend isolation: answers (no changes made)

1. **Isolated?** Yes. The drafts list says this draft has its own test database. It has its own sign-in accounts, which are stored in that database. It also runs its own local backend that serves the edge functions. It does not share the live app's database.

2. **What would touch the live app before you accept?**
   - (a) Migrations: no. They run on the draft's database only. They reach the live app only when the draft is accepted.
   - (b) Editing edge functions: no for the code. Running or deploying them here goes to the draft's backend. Any secret-backed outside services they call (email, payments, Google Sheets webhook, AI) are real, though.
   - (c) Deleting silent-auth: no. Once its source is removed, the tool deletes it only from the draft's test backend. It stays live until you accept and redeploy.

3. **Auth settings:** Unknown whether every setting is separate. Sign-in accounts are separate. Changing auth settings through the auth-settings tool needs your approval, and it may target the live project. I would not use it without asking you first.

4. **Sign-in emails from this preview:** Unknown. Only accounts that exist in the draft can request them. Whether the draft's local backend actually sends real email, or holds it locally, is not confirmed.

Nothing will be changed until you approve a specific request.
