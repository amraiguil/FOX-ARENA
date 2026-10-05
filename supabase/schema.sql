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
alter table public.media enable row level security;
create policy "Public media is readable" on public.media for select using (true);
create policy "Authenticated admins publish" on public.media for insert to authenticated
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
insert into storage.buckets (id,name,public) values ('media','media',true) on conflict (id) do update set public=true;
create policy "Public media files" on storage.objects for select using (bucket_id='media');
create policy "Authenticated uploads" on storage.objects for insert to authenticated
  with check (bucket_id='media' and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
