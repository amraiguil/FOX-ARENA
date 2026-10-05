# FOX Universe

The home page uses a persistent Three.js scene with the supplied fox mesh, a floating anime screen and a manga book. Scrolling brings each world into focus and scales the other two into connected satellites. Click a world selector to jump to its section. Reduced-motion preferences disable decorative movement.

Routes: /, /game, /anime, /manga, /login, /signup and /admin. The game also supports the original /#game address.

Anime and manga assets open in an accessible dialog with native video controls, a PDF viewer or an image viewer. The seeded titles are coming-soon previews, not playable episodes or chapters.

## Accounts and uploads

Localhost supports browser-only preview accounts and small uploads up to 2 MB. This is a development preview, not a shared account database.

For shared accounts and uploads, add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to Vercel, apply supabase/schema.sql to your Supabase project, and create the public media storage bucket. Configure allowed file types and size limits for your episodes.

Give the owner account an app_metadata role of admin through Supabase's server-side admin tools. Ordinary signups must not receive this claim. Database and storage policies enforce this role for publishing. Never put a service-role key into a VITE_ environment variable.

Rebuild after configuring environment variables. A deployment without Supabase configuration shows the catalogs and game, while real account creation is unavailable.

## Hosting

vercel.json builds the Vite app into dist and rewrites document routes to index.html. Large original FBX models are only archival repository files; optimized GLBs are used by the live website.
