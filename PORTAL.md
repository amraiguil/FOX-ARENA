# FOX Universe

The home page uses a persistent Three.js scene with the supplied fox mesh, a floating anime screen and a manga book. Scrolling brings each world into focus and scales the other two into connected satellites. Click a world selector to jump to its section. Reduced-motion preferences disable decorative movement.

The illustrated landing stage uses the original generated `public/branding/fox-world-v1.webp`, with its full-resolution PNG and exact generation prompt saved alongside it. The supplied FOX remains a live, pointer-responsive 3D model above the artwork. Main surfaces remain #CCFF00. The twelve-fighter fan uses transparent portraits rendered from the actual game models, with previous/next, thumbnail and left/right keyboard controls. Five cards are visible at a time, while all twelve thumbnails remain available and wrap to two rows on phones. Portraits are static previews; fighting and world transitions still use the real meshes. The layout takes composition cues from https://vibevibe.fun/vibe-vibers without reusing its artwork or content.

Routes: /, /game, /anime, /manga, /login, /signup, /forgot-password, /reset-password, /auth/callback and /admin. The game also supports the original /#game address.

Anime and manga assets open in an accessible dialog with native video controls, a PDF viewer or an image viewer. The seeded titles are coming-soon previews, not playable episodes or chapters.

## Accounts and uploads

Localhost supports browser-only preview accounts and uploads stored in IndexedDB. Release metadata remains in localStorage, and older saved uploads still work. Available space depends on your browser's storage quota. This is a development preview, not a shared account database.

For shared accounts and uploads, copy the variables in .env.example into the Vercel project settings, apply supabase/schema.sql to your Supabase project, and rebuild. Configure allowed storage file types and size limits for your episodes. The media bucket is private; api/media.js checks release visibility and issues signed links that expire after one hour. Published files are delivered through this endpoint. Existing public storage URLs are supported after migrating the bucket to private. Already issued links remain valid until they expire.

Give the owner account an app_metadata role of admin through Supabase's server-side admin tools, then set FOX_OWNER_EMAIL to that verified email on Vercel. Ordinary signups never receive this claim. Database and storage policies query the current server-controlled role for publishing and editing. The admin API validates the caller through Supabase Auth and reserves member role/access changes for the owner. It protects the owner from losing their own access. Never put the service-role key or provider secrets into VITE_ variables or Git.

## Google and X sign-in

1. In Supabase Authentication → URL Configuration, set the final website URL. Allow both https://YOUR-DOMAIN/auth/callback and http://127.0.0.1:5175/auth/callback for local testing. Also allow the root website URL for email templates if you customize them.
2. Enable Google in Supabase Authentication → Sign In / Providers. Create a Google web OAuth client, add the website origin, and use the Supabase callback URL shown in the provider dashboard as Google's authorized redirect URI. Put the client ID and secret into Supabase, not the website.
3. Enable X (OAuth 2.0) in Supabase. Register an X OAuth 2.0 application and use the same Supabase callback URL. Add the X client ID and client secret to the provider settings. The website uses the current `x` provider, not the legacy Twitter OAuth 1.0 provider.
4. Signup, OAuth and password recovery use PKCE and return to /auth/callback. The browser exchanges the code, saves the session, refreshes expiring tokens and clears callback parameters. Email signup asks the user to confirm their email when confirmation is enabled.
5. Configure email delivery and confirmation/recovery templates in Supabase. Password policy must require at least eight characters to match the form.

Provider references: https://supabase.com/docs/guides/auth/social-login/auth-google and https://supabase.com/docs/guides/auth/social-login/auth-twitter.

Without a configured backend, Google/X buttons show a setup message. They never fabricate a provider login. Preview email accounts are explicitly labeled and only exist on localhost.

## Control room

The admin dashboard includes real release counts, content search/filtering, editing, file replacement, drafts, publishing, unpublishing, archiving/restoring, member pagination and role/access controls, and homepage/announcement/world-visibility settings. Archived content remains available for restoration; it is not permanently deleted. Paused destinations show an opening-soon page, including direct game URLs. These controls govern the portal; the game engine and fighter balance remain configured in source code.

Member actions require the Vercel server function and service role key. Static local serving previews the content and settings flows, but does not run Vercel server functions. Use Vercel development or a deployment to test shared member/media integration.

## Manga chapters with multiple pages

Choose Manga in New release, then select up to 16 JPG/PNG/WebP images. Add files in batches, check their thumbnails, and move or remove pages to set the reading order. A chapter may instead contain one PDF; PDFs cannot be mixed with page images. Editing retains existing pages and lets you add, remove or rearrange them. Saved chapters open as one scrolling reader in both the public library and the admin preview.

The database stores page URLs in an ordered `media.pages` array, capped at 16 by both the application and SQL schema. Existing single-image/PDF releases remain compatible. Apply the updated supabase/schema.sql before deploying this version against an existing live database. Each cloud page is served through the same visibility-checked media endpoint, using a validated page index. Local chapter files survive page refresh through IndexedDB.

Rebuild after configuring environment variables. A deployment without Supabase configuration shows the catalogs and game, while real account creation is unavailable.

## Hosting

vercel.json builds the Vite app into dist and rewrites document routes to index.html. Large original FBX models are only archival repository files; optimized GLBs are used by the live website.
