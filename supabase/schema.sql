-- Apply in the Supabase SQL editor. Safe to run again on an existing FOX project.
create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('anime','manga')),
  title text not null,
  description text not null default '',
  cover text not null default '',
  asset text not null default '',
  number integer not null default 1,
  created_at timestamptz not null default now()
);
alter table public.media add column if not exists status text not null default 'published' check (status in ('published','draft','archived'));
alter table public.media add column if not exists pages text[] not null default '{}' check (cardinality(pages)<=16 and (type='manga' or cardinality(pages)=0));
alter table public.media enable row level security;
-- Read the live role so revoked access does not survive in a stale session claim.
create or replace function public.is_fox_admin() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from auth.users where id=auth.uid()
   and raw_app_meta_data->>'role'='admin'
   and (banned_until is null or banned_until<now()));
$$;
revoke all on function public.is_fox_admin() from public;
grant execute on function public.is_fox_admin() to anon, authenticated;
drop policy if exists "Public media is readable" on public.media;
drop policy if exists "Authenticated admins publish" on public.media;
drop policy if exists "Admins edit media" on public.media;
create policy "Public media is readable" on public.media for select using (status='published' or public.is_fox_admin());
create policy "Authenticated admins publish" on public.media for insert to authenticated with check (public.is_fox_admin());
create policy "Admins edit media" on public.media for update to authenticated using (public.is_fox_admin()) with check (public.is_fox_admin());
grant select on public.media to anon, authenticated;
grant insert, update on public.media to authenticated;

create table if not exists public.site_settings (id integer primary key check(id=1), value jsonb not null);
insert into public.site_settings (id,value) values(1,'{"headline":"ONE SPIRIT. THREE WORLDS.","tagline":"A place to play. A story to follow. A world waiting on the other side.","announcement":"","game_enabled":true,"anime_enabled":true,"manga_enabled":true}') on conflict(id) do nothing;
alter table public.site_settings enable row level security;
drop policy if exists "Read site settings" on public.site_settings;
drop policy if exists "Admins edit settings" on public.site_settings;
create policy "Read site settings" on public.site_settings for select using (true);
create policy "Admins edit settings" on public.site_settings for update to authenticated using(public.is_fox_admin()) with check(public.is_fox_admin());
grant select on public.site_settings to anon, authenticated;
grant update on public.site_settings to authenticated;

-- Private originals keep drafts private. api/media.js issues short lived links
-- only for a published release or a verified administrator.
insert into storage.buckets (id,name,public) values ('media','media',false) on conflict(id) do update set public=false;
drop policy if exists "Public media files" on storage.objects;
drop policy if exists "Authenticated uploads" on storage.objects;
drop policy if exists "Admins read originals" on storage.objects;
create policy "Admins read originals" on storage.objects for select to authenticated using(bucket_id='media' and public.is_fox_admin());
create policy "Authenticated uploads" on storage.objects for insert to authenticated with check(bucket_id='media' and public.is_fox_admin());
