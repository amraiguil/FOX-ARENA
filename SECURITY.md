# Security

How the FOX website keeps accounts and content safe, and what to check when you connect Supabase.

## The five rules, and where this site stands

1. **No secret keys in the browser.** The browser only ever gets `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. The anon key is public by design: it can only do what the database rules
   (row level security, below) allow. The service-role key is used only inside `api/admin.js` and
   `api/media.js`, which run on Vercel's servers and never ship to the browser.
2. **Secrets live in environment variables, not in the repo.** `.env` and `.env.*` are git-ignored; only
   `.env.example` (placeholders) is committed. Never give a secret a `VITE_` name: Vite copies every
   `VITE_` variable into the public JavaScript.
3. **Git history is clean.** The full history was scanned for Supabase, AWS, OpenAI/Anthropic, GitHub,
   Slack, Stripe and Google keys, private keys and signed tokens: nothing found. If a real key is ever
   committed, deleting it is not enough: rotate it in the provider's dashboard.
4. **Every route checks who is asking.**
   - `api/admin.js` verifies the caller's session with Supabase on every request, requires the
     server-side `app_metadata.role = 'admin'` (users cannot edit `app_metadata`), and only the account in
     `FOX_OWNER_EMAIL` can promote, demote or suspend members.
   - `api/media.js` serves drafts only to a verified administrator.
   - The admin screen re-checks the role with the server each time it opens; the copy of the account kept
     in the browser is never trusted for that.
   - The database rules check the role again on every read and write (below).
5. **Row level security is on** for `public.media` and `public.site_settings`, and the media storage
   bucket is private (`supabase/schema.sql`). Only administrators can add or edit releases, change site
   settings or upload files; visitors can read published releases only.

Browser security headers are set for every page in `vercel.json`: a Content Security Policy (scripts only
from this site, no plugins, framing only by this site), HSTS, `nosniff`, `X-Frame-Options`,
`Referrer-Policy` and `Permissions-Policy`.

## When you connect Supabase

1. In Vercel, add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` (mark it **Sensitive**) and `FOX_OWNER_EMAIL`.
2. Run `supabase/schema.sql` in the Supabase SQL editor (safe to run again).
3. Check the rules are in place:
   ```sql
   select schemaname, tablename, rowsecurity from pg_tables where schemaname = 'public';
   select schemaname, tablename, policyname, cmd, roles from pg_policies
   where schemaname in ('public', 'storage') order by 1, 2;
   ```
   Every public table must show `rowsecurity = true`.
4. Check who is an administrator (only accounts you know should be listed):
   ```sql
   select email, created_at, last_sign_in_at from auth.users
   where raw_app_meta_data->>'role' = 'admin';
   ```
5. In Supabase Authentication settings: keep email confirmation on, turn on leaked-password protection,
   and only enable the sign-in providers you use.

## Reporting a problem

If someone reports a vulnerability, ask for the details first (steps to reproduce, the affected URL).
Do not pay before you have verified a report, and never send keys, passwords or database access.
