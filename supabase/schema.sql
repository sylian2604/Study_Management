-- Safe to run again. Renames the original nep_ tables in place, so existing rows are kept.
do $$
begin
  if to_regclass('public.nep_profiles') is not null and to_regclass('public.sm_profiles') is null then
    alter table public.nep_profiles rename to sm_profiles;
  end if;
  if to_regclass('public.nep_subjects') is not null and to_regclass('public.sm_subjects') is null then
    alter table public.nep_subjects rename to sm_subjects;
  end if;
end $$;

create table if not exists public.sm_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  background_path text,
  check (background_path is null or split_part(background_path, '/', 1) = user_id::text)
);

create table if not exists public.sm_subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  code text not null check (char_length(btrim(code)) between 1 and 24),
  cover_path text,
  created_at timestamptz not null default now(),
  check (cover_path is null or split_part(cover_path, '/', 1) = user_id::text)
);
-- The same subject code may appear in several folders, for example when a course is retaken.
drop index if exists public.nep_subject_owner_code;
drop index if exists public.sm_subject_owner_code;

create table if not exists public.sm_folders (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.sm_folders add column if not exists cover_path text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sm_folders_cover_path_owner') then
    alter table public.sm_folders add constraint sm_folders_cover_path_owner
      check (cover_path is null or split_part(cover_path, '/', 1) = user_id::text);
  end if;
end $$;

alter table public.sm_subjects
  add column if not exists folder_id uuid,
  add column if not exists quiz_set text check (quiz_set ~ '^[a-z0-9-]{1,100}$');

do $$
declare
  old_key text;
begin
  -- Key subjects per user, so the same guest data can be copied into more than one account.
  select conname into old_key from pg_constraint
    where conrelid = 'public.sm_subjects'::regclass and contype = 'p' and cardinality(conkey) = 1;
  if old_key is not null then
    execute format('alter table public.sm_subjects drop constraint %I, add primary key (user_id, id)', old_key);
  end if;
  -- Including user_id keeps a subject from pointing at someone else's folder.
  if not exists (select 1 from pg_constraint where conname = 'sm_subjects_folder_fkey') then
    alter table public.sm_subjects add constraint sm_subjects_folder_fkey
      foreign key (user_id, folder_id) references public.sm_folders (user_id, id) on delete set null (folder_id);
  end if;
end $$;

alter table public.sm_profiles enable row level security;
alter table public.sm_subjects enable row level security;
alter table public.sm_folders enable row level security;
revoke all on public.sm_profiles, public.sm_subjects, public.sm_folders from public, anon, authenticated;
grant select, insert, update on public.sm_profiles to authenticated;
grant select, insert, update, delete on public.sm_subjects, public.sm_folders to authenticated;

drop policy if exists nep_own_profile on public.sm_profiles;
drop policy if exists sm_own_profile on public.sm_profiles;
create policy sm_own_profile on public.sm_profiles
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists nep_own_subjects on public.sm_subjects;
drop policy if exists sm_own_subjects on public.sm_subjects;
create policy sm_own_subjects on public.sm_subjects
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists sm_own_folders on public.sm_folders;
create policy sm_own_folders on public.sm_folders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The bucket keeps its original id: Supabase cannot rename a bucket without re-uploading every image.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nep-images', 'nep-images', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists nep_image_read on storage.objects;
drop policy if exists sm_image_read on storage.objects;
create policy sm_image_read on storage.objects for select to authenticated
  using (bucket_id = 'nep-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists nep_image_upload on storage.objects;
drop policy if exists sm_image_upload on storage.objects;
create policy sm_image_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'nep-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists nep_image_remove on storage.objects;
drop policy if exists sm_image_remove on storage.objects;
create policy sm_image_remove on storage.objects for delete to authenticated
  using (bucket_id = 'nep-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

notify pgrst, 'reload schema';

-- Planner rows are scoped to the same account as their parent subject.
create table if not exists public.sm_planner_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  subject_id uuid,
  kind text not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  note text not null default '' check (char_length(note) <= 4000),
  planned_at timestamptz,
  due_at timestamptz,
  url text not null default '' check (char_length(url) <= 2048),
  week integer check (week between 1 and 99),
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, subject_id) references public.sm_subjects (user_id, id) on delete cascade,
  check (planned_at is null or due_at is null or planned_at <= due_at),
  check (kind not in ('task', 'resource', 'roadmap') or subject_id is not null),
  check (kind <> 'task' or due_at is not null),
  check (kind <> 'event' or planned_at is not null)
);
alter table public.sm_planner_entries
  add column if not exists done boolean not null default false,
  drop constraint if exists sm_planner_entries_kind_check,
  drop constraint if exists sm_planner_entries_daily_check;
alter table public.sm_planner_entries
  add constraint sm_planner_entries_kind_check check (kind in ('task', 'event', 'resource', 'roadmap', 'goal', 'daily')),
  add constraint sm_planner_entries_daily_check check (
    (kind = 'daily' and planned_at is not null and due_at is null and subject_id is null)
    or kind = 'task'
    or (kind not in ('daily', 'task') and not done)
  );

create index if not exists sm_planner_reminders_idx on public.sm_planner_entries (user_id, due_at) where kind = 'task';

create table if not exists public.sm_push_subscriptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) <= 2048 and endpoint like 'https://%'),
  p256dh text not null check (p256dh ~ '^[a-zA-Z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[a-zA-Z0-9_-]{22}$'),
  primary key (user_id, endpoint)
);

create table if not exists public.sm_reminder_deliveries (
  user_id uuid not null,
  entry_id uuid not null,
  slot text not null,
  destination text not null,
  lease uuid not null default gen_random_uuid(),
  leased_until timestamptz not null default now(),
  delivered_at timestamptz,
  primary key (user_id, entry_id, slot, destination),
  foreign key (user_id, entry_id) references public.sm_planner_entries (user_id, id) on delete cascade
);

alter table public.sm_reminder_deliveries
  add column if not exists lease uuid not null default gen_random_uuid(),
  add column if not exists leased_until timestamptz not null default now(),
  add column if not exists delivered_at timestamptz;

create or replace function public.sm_claim_reminder(owner_id uuid, task_id uuid, job_slot text, target text, token uuid)
returns boolean
language sql
set search_path = ''
as $$
  with claimed as (
    insert into public.sm_reminder_deliveries (user_id, entry_id, slot, destination, lease, leased_until)
    values (owner_id, task_id, job_slot, target, token, now() + interval '2 minutes')
    on conflict (user_id, entry_id, slot, destination) do update
      set lease = excluded.lease, leased_until = excluded.leased_until
      where sm_reminder_deliveries.delivered_at is null and sm_reminder_deliveries.leased_until <= now()
    returning 1
  )
  select exists (select 1 from claimed)
$$;
revoke all on function public.sm_claim_reminder(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.sm_claim_reminder(uuid, uuid, text, text, uuid) to service_role;

alter table public.sm_planner_entries enable row level security;
alter table public.sm_push_subscriptions enable row level security;
alter table public.sm_reminder_deliveries enable row level security;
revoke all on public.sm_planner_entries, public.sm_push_subscriptions, public.sm_reminder_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.sm_planner_entries, public.sm_push_subscriptions to authenticated;
grant select, insert, update, delete on public.sm_planner_entries, public.sm_push_subscriptions, public.sm_reminder_deliveries to service_role;

drop policy if exists sm_own_planner on public.sm_planner_entries;
create policy sm_own_planner on public.sm_planner_entries
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists sm_own_push on public.sm_push_subscriptions;
create policy sm_own_push on public.sm_push_subscriptions
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Grades, checklist items, notes and the GPA target. "data" is JSON kept as text so the app can compare it exactly.
create table if not exists public.sm_study_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('grade', 'checklist', 'note', 'target')),
  id text not null check (char_length(id) between 1 and 100),
  data text not null check (char_length(data) <= 1000000),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
alter table public.sm_study_items enable row level security;
revoke all on public.sm_study_items from public, anon, authenticated;
grant select, insert, update, delete on public.sm_study_items to authenticated;
drop policy if exists sm_own_study_items on public.sm_study_items;
create policy sm_own_study_items on public.sm_study_items
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
