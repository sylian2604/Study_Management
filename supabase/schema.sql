-- Safe to run again. Renames the original nep_ tables in place, so existing rows are kept.
do $$
begin
  if to_regclass('public.nep_profiles') is not null and to_regclass('public.sm_profiles') is null then
    alter table public.nep_profiles rename to sm_profiles;
  end if;
  if to_regclass('public.nep_subjects') is not null and to_regclass('public.sm_subjects') is null then
    alter table public.nep_subjects rename to sm_subjects;
  end if;
  if to_regclass('public.nep_subject_owner_code') is not null and to_regclass('public.sm_subject_owner_code') is null then
    alter index public.nep_subject_owner_code rename to sm_subject_owner_code;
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
create unique index if not exists sm_subject_owner_code
  on public.sm_subjects (user_id, lower(btrim(code)));

alter table public.sm_profiles enable row level security;
alter table public.sm_subjects enable row level security;
revoke all on public.sm_profiles, public.sm_subjects from public, anon, authenticated;
grant select, insert, update on public.sm_profiles to authenticated;
grant select, insert, update, delete on public.sm_subjects to authenticated;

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
