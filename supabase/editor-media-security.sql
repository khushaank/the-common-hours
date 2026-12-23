-- Run manually after the existing upgrades listed in README.md, including
-- require-desk-mfa.sql, expand-note-editor.sql, and reader-polls.sql.
-- Safe to rerun. No content is published or removed by this migration.
begin;
set local lock_timeout = '5s';

-- These tables did not previously record upload/creation time. Historical media
-- uses its earliest known photo date when available; otherwise the migration time.
alter table public.qmargin_b74_media add column if not exists created_at timestamptz not null default now();
alter table public.qmargin_b74_carousels add column if not exists created_at timestamptz not null default now();
update public.qmargin_b74_media m set created_at = history.created_at
from (select media_id, min(created_at) created_at from public.qmargin_b74_weekly_photos group by media_id) history
where m.id = history.media_id and m.created_at > history.created_at;
create index if not exists qmargin_b74_media_newest on public.qmargin_b74_media (created_at desc, id desc);
create index if not exists qmargin_b74_carousels_newest on public.qmargin_b74_carousels (created_at desc, id desc);
grant select (created_at) on public.qmargin_b74_media, public.qmargin_b74_carousels to authenticated;

-- The guard is additional to existing owner/admin policies and grants.
-- It does not grant write access, and is independent of client-side UI checks.
create or replace function qmargin_b74_private.editor_admin()
returns boolean language sql stable security invoker set search_path = '' as $$
  select auth.uid() is not null
    and (auth.jwt()->>'aal') = 'aal2'
    and (auth.jwt()->>'is_anonymous') is distinct from 'true'
    and exists (select 1 from public.qmargin_b74_admins where user_id = auth.uid());
$$;
revoke all on function qmargin_b74_private.editor_admin() from public, anon, authenticated;
grant execute on function qmargin_b74_private.editor_admin() to authenticated;

do $$
declare target text; operation text; policy_name text;
begin
  foreach target in array array['qmargin_b74_posts', 'qmargin_b74_media', 'qmargin_b74_photos',
    'qmargin_b74_weekly_photos', 'qmargin_b74_asset_details', 'qmargin_b74_working_drafts',
    'qmargin_b74_carousels', 'qmargin_b74_carousel_photos', 'qmargin_b74_references'] loop
    if to_regclass('public.' || target) is null then continue; end if;
    execute format('alter table public.%I enable row level security', target);
    foreach operation in array array['insert', 'update', 'delete'] loop
      policy_name := 'desk_mfa_' || operation;
      execute format('drop policy if exists %I on public.%I', policy_name, target);
      execute format('create policy %I on public.%I as restrictive for %s to authenticated %s',
        policy_name, target, operation,
        case when operation = 'insert' then 'with check ((select qmargin_b74_private.editor_admin()))'
          when operation = 'delete' then 'using ((select qmargin_b74_private.editor_admin()))'
          else 'using ((select qmargin_b74_private.editor_admin())) with check ((select qmargin_b74_private.editor_admin()))' end);
    end loop;
  end loop;
end;
$$;

-- An audio block stores a standard attachment reference. Notes are now also
-- allowed to reference attachments; publication and exact reference are required.
alter policy qmargin_b74_public_read_attachments on storage.objects using (
  bucket_id = 'qmargin-b74-attachments'
  and storage.allow_any_operation(array['object.get_authenticated', 'object.get_authenticated_info'])
  and exists (
    select 1 from public.qmargin_b74_posts post where post.published
      and (post.is_note or starts_with(post.body, '<!-- common-hours-markdown -->'))
      and strpos(post.body, '](attachment:' || storage.objects.name || ')') > 0
  )
);
-- Apply only to this journal's bucket; other applications' policies stay in force.
drop policy if exists desk_mfa_upload on storage.objects;
create policy desk_mfa_upload on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'qmargin-b74-attachments' or (select qmargin_b74_private.editor_admin()));
drop policy if exists desk_mfa_update_file on storage.objects;
create policy desk_mfa_update_file on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'qmargin-b74-attachments' or (select qmargin_b74_private.editor_admin()))
  with check (bucket_id <> 'qmargin-b74-attachments' or (select qmargin_b74_private.editor_admin()));
drop policy if exists desk_mfa_delete_file on storage.objects;
create policy desk_mfa_delete_file on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'qmargin-b74-attachments' or (select qmargin_b74_private.editor_admin()));

notify pgrst, 'reload schema';
commit;
