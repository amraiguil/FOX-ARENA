# Connect FOX to live accounts

The website is built. These steps activate shared accounts, Google/X sign-in, uploads and member controls. Local preview accounts are separate from your real accounts.

## 1. Create the project

Open https://supabase.com/dashboard, sign in and create a project named `fox-arena`. Keep your database password private. When the project finishes provisioning, open **Connect** and find the **Project URL** and **Publishable key**. The public key is safe to share with the developer connecting your website.

## 2. Create the database and private storage

In the project's **SQL Editor**, create a query, paste `supabase/schema.sql`, and run it. This creates the content library, site settings, admin policies and private media bucket. It can be run again if you already used the earlier schema.

In **Storage → media**, choose a file size limit appropriate for your videos. Keep the bucket private. Use MP4/WebM for episodes, and either one PDF or up to 16 JPG/PNG/WebP images per manga chapter. Cover artwork must be JPG/PNG/WebP. Existing projects should run the updated schema again to add the ordered chapter-page column and its 16-image limit.

## 3. Connect Vercel

Set these project environment variables in Vercel:

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | Publishable key or legacy anon key |
| `SUPABASE_URL` | Same Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only legacy service_role key from Supabase API Keys |
| `FOX_OWNER_EMAIL` | The email of your verified FOX owner account |

Keep the service_role key in Vercel's environment settings. Never paste it into the website, GitHub source or chat. Rebuild/redeploy after setting the variables. The server key powers member controls and signed private media delivery.

## 4. Give yourself owner access

Create your real account through the FOX signup page and confirm your email. Then run this query in Supabase's SQL Editor, replacing the example email with your own verified account:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || '{"role":"admin"}'::jsonb
where lower(email) = lower('YOUR-OWNER-EMAIL');
```

The email must match `FOX_OWNER_EMAIL`. Log out and back in. Open `/admin` to enter the control room. Ordinary accounts are members; they do not get administrator permissions. The owner can grant or remove other administrators from the Members tab.

## 5. Connect Google and X

In **Authentication → URL Configuration**, set the website's final URL and allow `https://YOUR-DOMAIN/auth/callback`. For development also allow `http://127.0.0.1:5175/auth/callback`.

Enable **Google** in Authentication's provider settings. In Google Cloud, register a web OAuth client. Use your website origin and the Supabase callback URL shown in the Google provider settings. Enter Google's client ID and secret in Supabase.

Enable **X (OAuth 2.0)** in Supabase. Register an OAuth 2.0 application in the X developer dashboard, with the Supabase callback URL. Enter its client ID and secret in Supabase. The website uses provider `x`.

Provider instructions: [Google](https://supabase.com/docs/guides/auth/social-login/auth-google), [X](https://supabase.com/docs/guides/auth/social-login/auth-twitter).

## 6. Check the live flow

Configure your email sender in Supabase and test signup confirmation and password recovery. Test Google and X with an ordinary account; they must not see the control room. Sign in as the owner, save a draft release, preview it, publish it and check the public library. Archive it and verify that the public library no longer lists it. Signed file links previously issued expire within one hour.

The admin dashboard manages releases, member access and portal settings. Fighter balance and other game engine changes are maintained in source code.
