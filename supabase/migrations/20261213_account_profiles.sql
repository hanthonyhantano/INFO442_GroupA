-- Account profile (display name + profile picture) for each signed-in producer.
-- One row per auth user; each user can only read and change their own row.
-- Run once in the Supabase SQL editor.
begin;

create table if not exists public.account_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  -- Small JPEG data URL (resized to 400px in the browser before upload).
  avatar text check (avatar is null or char_length(avatar) <= 400000),
  updated_at timestamptz not null default now()
);

alter table public.account_profiles enable row level security;

drop policy if exists "Read own account profile" on public.account_profiles;
create policy "Read own account profile" on public.account_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Create own account profile" on public.account_profiles;
create policy "Create own account profile" on public.account_profiles
  for insert to authenticated
  with check (user_id = (select auth.uid())
              and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));

drop policy if exists "Update own account profile" on public.account_profiles;
create policy "Update own account profile" on public.account_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));

revoke all on public.account_profiles from anon;
grant select, insert, update on public.account_profiles to authenticated;

commit;