-- Phase 5: security, storage-path, and data-integrity fixes.
-- Run this script in the Supabase SQL editor AFTER 0004_payments.sql.

-- ---------------------------------------------------------------------------
-- 1. Profiles are only visible to members of the same ACTIVE club.
-- ---------------------------------------------------------------------------

create or replace function public.has_shared_club(p_other_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs
      on theirs.club_id = mine.club_id
     and theirs.active = true
    where mine.user_id = auth.uid()
      and mine.active = true
      and theirs.user_id = p_other_user_id
  );
$$;

revoke all on function public.has_shared_club(uuid) from public;
grant execute on function public.has_shared_club(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Immutable evidence registry
--
-- Submitted task proof files and payment batch files must stay immutable even
-- if the parent task, event, batch, or payment row is later removed. Triggers
-- record each evidence path in an append-only registry, and the storage
-- policies below refuse UPDATE / DELETE / re-INSERT for registered paths.
-- ---------------------------------------------------------------------------

create table if not exists public.immutable_storage_paths (
  bucket_id text not null,
  object_name text not null,
  created_at timestamptz not null default now(),
  primary key (bucket_id, object_name)
);

alter table public.immutable_storage_paths enable row level security;
revoke all on table public.immutable_storage_paths from public;
revoke all on table public.immutable_storage_paths from anon;
revoke all on table public.immutable_storage_paths from authenticated;

create or replace function public.is_immutable_evidence(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.immutable_storage_paths e
    where e.bucket_id = p_bucket
      and e.object_name = p_name
  );
$$;

revoke all on function public.is_immutable_evidence(text, text) from public;
grant execute on function public.is_immutable_evidence(text, text) to authenticated;

create or replace function public.record_storage_evidence()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
  v_bucket text;
  v_path text;
begin
  v_payload := to_jsonb(new);

  if tg_table_name = 'tasks' then
    v_bucket := 'task-files';
    v_path := nullif(trim(coalesce(v_payload ->> 'submission_file_path', '')), '');
  elsif tg_table_name = 'task_updates' then
    v_bucket := 'task-files';
    v_path := nullif(trim(coalesce(v_payload ->> 'file_path', '')), '');
  elsif tg_table_name = 'payment_batches' then
    v_bucket := 'payment-files';
    v_path := nullif(trim(coalesce(v_payload ->> 'sheet_path', '')), '');
  elsif tg_table_name = 'payments' then
    v_bucket := 'payment-files';
    v_path := nullif(trim(coalesce(v_payload ->> 'screenshot_path', '')), '');
  else
    return new;
  end if;

  if v_path is not null then
    insert into public.immutable_storage_paths (bucket_id, object_name)
    values (v_bucket, v_path)
    on conflict (bucket_id, object_name) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.record_storage_evidence() from public;
revoke all on function public.record_storage_evidence() from anon;
revoke all on function public.record_storage_evidence() from authenticated;

drop trigger if exists trg_record_task_evidence on public.tasks;
create trigger trg_record_task_evidence
  after insert or update of submission_file_path on public.tasks
  for each row execute function public.record_storage_evidence();

drop trigger if exists trg_record_task_update_evidence on public.task_updates;
create trigger trg_record_task_update_evidence
  after insert on public.task_updates
  for each row execute function public.record_storage_evidence();

drop trigger if exists trg_record_payment_batch_evidence on public.payment_batches;
create trigger trg_record_payment_batch_evidence
  after insert or update of sheet_path on public.payment_batches
  for each row execute function public.record_storage_evidence();

drop trigger if exists trg_record_payment_evidence on public.payments;
create trigger trg_record_payment_evidence
  after insert or update of screenshot_path on public.payments
  for each row execute function public.record_storage_evidence();

-- Backfill evidence paths for data that already existed before this migration.
insert into public.immutable_storage_paths (bucket_id, object_name)
select distinct bucket_id, object_name
from (
  select 'task-files' as bucket_id,
         nullif(trim(coalesce(submission_file_path, '')), '') as object_name
  from public.tasks
  union all
  select 'task-files',
         nullif(trim(coalesce(file_path, '')), '')
  from public.task_updates
  union all
  select 'payment-files',
         nullif(trim(coalesce(sheet_path, '')), '')
  from public.payment_batches
  union all
  select 'payment-files',
         nullif(trim(coalesce(screenshot_path, '')), '')
  from public.payments
) paths
where object_name is not null
on conflict (bucket_id, object_name) do nothing;

-- The registry is append-only: once a path is recorded as evidence it can
-- never be updated or removed, even by a direct SQL/API call.
create or replace function public.prevent_immutable_evidence_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Recorded evidence paths cannot be modified or deleted';
end;
$$;

revoke all on function public.prevent_immutable_evidence_change() from public;
revoke all on function public.prevent_immutable_evidence_change() from anon;
revoke all on function public.prevent_immutable_evidence_change() from authenticated;

drop trigger if exists trg_immutable_storage_paths_append_only
  on public.immutable_storage_paths;
create trigger trg_immutable_storage_paths_append_only
  before update or delete on public.immutable_storage_paths
  for each row execute function public.prevent_immutable_evidence_change();

-- ---------------------------------------------------------------------------
-- 3. Storage path validation helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_safe_storage_object_name(p_name text)
returns boolean
language sql
immutable
as $$
  select p_name is not null
    and char_length(p_name) between 3 and 500
    and position('..' in p_name) = 0
    and position(chr(92) in p_name) = 0
    and p_name ~ '^[A-Za-z0-9/_.-]+$';
$$;

revoke all on function public.is_safe_storage_object_name(text) from public;

create or replace function public.storage_object_exists(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from storage.objects o
    where o.bucket_id = p_bucket
      and o.name = p_name
  );
$$;

revoke all on function public.storage_object_exists(text, text) from public;

create or replace function public.is_safe_task_storage_path(
  p_club_id uuid,
  p_task_id uuid,
  p_path text
)
returns boolean
language sql
immutable
as $$
  select p_club_id is not null
    and p_task_id is not null
    and public.is_safe_storage_object_name(p_path)
    and array_length(string_to_array(p_path, '/'), 1) = 3
    and split_part(p_path, '/', 1) = p_club_id::text
    and split_part(p_path, '/', 2) = p_task_id::text
    and split_part(p_path, '/', 3) <> '';
$$;

revoke all on function public.is_safe_task_storage_path(uuid, uuid, text) from public;

create or replace function public.is_safe_payment_storage_path(
  p_club_id uuid,
  p_path text,
  p_kind text
)
returns boolean
language sql
immutable
as $$
  select p_club_id is not null
    and public.is_safe_storage_object_name(p_path)
    and p_kind in ('sheet', 'screenshots')
    and array_length(string_to_array(p_path, '/'), 1) = 5
    and split_part(p_path, '/', 1) = p_club_id::text
    and split_part(p_path, '/', 2) = 'payment-batches'
    and split_part(p_path, '/', 3) <> ''
    and split_part(p_path, '/', 4) = p_kind
    and split_part(p_path, '/', 5) <> ''
    and case
      when p_kind = 'sheet' then lower(p_path) ~ '[.](xlsx|csv)$'
      else lower(p_path) ~ '[.](png|jpe?g|webp)$'
    end;
$$;

revoke all on function public.is_safe_payment_storage_path(uuid, text, text) from public;

create or replace function public.is_safe_proof_link(p_link text)
returns boolean
language sql
immutable
as $$
  select p_link is not null
    and char_length(p_link) <= 2000
    and p_link ~* '^https?://[^[:space:]]+$';
$$;

revoke all on function public.is_safe_proof_link(text) from public;

-- ---------------------------------------------------------------------------
-- 4. Task-files storage: scope objects to a real task in the caller's club
-- ---------------------------------------------------------------------------

create or replace function public.can_access_club_storage_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_folders text[];
  v_club_id uuid;
  v_task_id uuid;
begin
  if not public.is_safe_storage_object_name(p_name) then
    return false;
  end if;

  v_folders := storage.foldername(p_name);
  if coalesce(array_length(v_folders, 1), 0) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    return false;
  end if;

  v_club_id := v_folders[1]::uuid;
  v_task_id := v_folders[2]::uuid;

  if not public.is_club_member(v_club_id) then
    return false;
  end if;

  return exists (
    select 1
    from public.tasks t
    where t.id = v_task_id
      and t.club_id = v_club_id
  );
end;
$$;

revoke all on function public.can_access_club_storage_path(text) from public;
grant execute on function public.can_access_club_storage_path(text) to authenticated;

create or replace function public.can_upload_task_file(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_folders text[];
  v_club_id uuid;
  v_task_id uuid;
begin
  if not public.is_safe_storage_object_name(p_name)
     or public.is_immutable_evidence('task-files', p_name)
  then
    return false;
  end if;

  v_folders := storage.foldername(p_name);
  if coalesce(array_length(v_folders, 1), 0) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    return false;
  end if;

  v_club_id := v_folders[1]::uuid;
  v_task_id := v_folders[2]::uuid;

  if not public.is_club_member(v_club_id) then
    return false;
  end if;

  return exists (
    select 1
    from public.tasks t
    where t.id = v_task_id
      and t.club_id = v_club_id
      and t.assignee_id = auth.uid()
      and t.status in ('in_progress', 'changes_requested')
  );
end;
$$;

revoke all on function public.can_upload_task_file(text) from public;
grant execute on function public.can_upload_task_file(text) to authenticated;

create or replace function public.can_manage_task_file(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_folders text[];
  v_club_id uuid;
  v_task_id uuid;
begin
  if not public.is_safe_storage_object_name(p_name)
     or public.is_immutable_evidence('task-files', p_name)
  then
    return false;
  end if;

  v_folders := storage.foldername(p_name);
  if coalesce(array_length(v_folders, 1), 0) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    return false;
  end if;

  v_club_id := v_folders[1]::uuid;
  v_task_id := v_folders[2]::uuid;

  if not public.is_club_member(v_club_id) then
    return false;
  end if;

  if public.is_club_chair(v_club_id) then
    return exists (
      select 1
      from public.tasks t
      where t.id = v_task_id
        and t.club_id = v_club_id
    );
  end if;

  return exists (
    select 1
    from public.tasks t
    where t.id = v_task_id
      and t.club_id = v_club_id
      and (
        t.assignee_id = auth.uid()
        or exists (
          select 1
          from public.memberships m
          where m.club_id = v_club_id
            and m.portfolio_id = t.portfolio_id
            and m.user_id = auth.uid()
            and m.role = 'lead'
            and m.active = true
        )
      )
  );
end;
$$;

revoke all on function public.can_manage_task_file(text) from public;
grant execute on function public.can_manage_task_file(text) to authenticated;

drop policy if exists task_files_select_member on storage.objects;
create policy task_files_select_member on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-files'
    and public.can_access_club_storage_path(name)
  );

drop policy if exists task_files_insert_member on storage.objects;
create policy task_files_insert_member on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-files'
    and not public.is_immutable_evidence('task-files', name)
    and public.can_upload_task_file(name)
  );

drop policy if exists task_files_update_member on storage.objects;
create policy task_files_update_member on storage.objects
  for update to authenticated
  using (
    bucket_id = 'task-files'
    and not public.is_immutable_evidence('task-files', name)
    and public.can_access_club_storage_path(name)
    and public.can_manage_task_file(name)
  )
  with check (
    bucket_id = 'task-files'
    and not public.is_immutable_evidence('task-files', name)
    and public.can_access_club_storage_path(name)
    and public.can_manage_task_file(name)
  );

drop policy if exists task_files_delete_member on storage.objects;
create policy task_files_delete_member on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-files'
    and not public.is_immutable_evidence('task-files', name)
    and public.can_access_club_storage_path(name)
    and public.can_manage_task_file(name)
  );

-- ---------------------------------------------------------------------------
-- 5. Payment-files storage: only chair/treasurer paths inside payment-batches
-- ---------------------------------------------------------------------------

create or replace function public.can_access_payment_storage_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_folders text[];
  v_club_id uuid;
begin
  if not public.is_safe_storage_object_name(p_name) then
    return false;
  end if;

  v_folders := storage.foldername(p_name);
  if coalesce(array_length(v_folders, 1), 0) <> 4 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  v_club_id := v_folders[1]::uuid;

  if not public.can_view_payments_for_club(v_club_id) then
    return false;
  end if;

  return public.is_safe_payment_storage_path(v_club_id, p_name, v_folders[4]);
end;
$$;

revoke all on function public.can_access_payment_storage_path(text) from public;
grant execute on function public.can_access_payment_storage_path(text) to authenticated;

-- Payment files can be read by viewers, but once a sheet or screenshot is
-- recorded as batch evidence nobody (including chair/treasurer) may overwrite
-- or delete it through the storage API.
drop policy if exists payment_files_select_viewer on storage.objects;
create policy payment_files_select_viewer on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-files'
    and public.can_access_payment_storage_path(name)
  );

drop policy if exists payment_files_insert_viewer on storage.objects;
create policy payment_files_insert_viewer on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'payment-files'
    and not public.is_immutable_evidence('payment-files', name)
    and public.can_access_payment_storage_path(name)
  );

drop policy if exists payment_files_update_viewer on storage.objects;
create policy payment_files_update_viewer on storage.objects
  for update to authenticated
  using (
    bucket_id = 'payment-files'
    and not public.is_immutable_evidence('payment-files', name)
    and public.can_access_payment_storage_path(name)
  )
  with check (
    bucket_id = 'payment-files'
    and not public.is_immutable_evidence('payment-files', name)
    and public.can_access_payment_storage_path(name)
  );

drop policy if exists payment_files_delete_viewer on storage.objects;
create policy payment_files_delete_viewer on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'payment-files'
    and not public.is_immutable_evidence('payment-files', name)
    and public.can_access_payment_storage_path(name)
  );

-- ---------------------------------------------------------------------------
-- 6. Task proof validation in triggers and transition RPC
-- ---------------------------------------------------------------------------

create or replace function public.enforce_task_permissions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_actor_portfolio uuid;
  v_event_club uuid;
  v_portfolio_club uuid;
  v_blocker_club uuid;
  v_blocker_status text;
  v_assignee_role text;
  v_is_chair_actor boolean := false;
  v_is_lead_actor boolean := false;
  v_status_changed boolean := false;
begin
  -- Verify event belongs to club.
  select club_id into v_event_club
  from public.events
  where id = new.event_id;

  if v_event_club is null or v_event_club <> new.club_id then
    raise exception 'Event does not belong to this club';
  end if;

  -- Verify portfolio belongs to club.
  select club_id into v_portfolio_club
  from public.portfolios
  where id = new.portfolio_id;

  if v_portfolio_club is null or v_portfolio_club <> new.club_id then
    raise exception 'Portfolio does not belong to this club';
  end if;

  -- Verify blocked_by task (if set) belongs to club and does not create a cycle.
  if new.blocked_by is not null then
    if new.blocked_by = new.id then
      raise exception 'A task cannot be blocked by itself';
    end if;

    select club_id into v_blocker_club
    from public.tasks
    where id = new.blocked_by;

    if v_blocker_club is null or v_blocker_club <> new.club_id then
      raise exception 'Blocking task does not belong to this club';
    end if;

    if public.would_create_dependency_cycle(new.id, new.blocked_by) then
      raise exception 'Circular task dependencies are not allowed';
    end if;
  end if;

  -- A task assigned to the chair cannot require chair approval.
  if new.assignee_id is not null then
    select role into v_assignee_role
    from public.memberships
    where club_id = new.club_id
      and user_id = new.assignee_id
      and active = true;

    if new.needs_chair_approval and v_assignee_role = 'chair' then
      raise exception 'A task assigned to the chair cannot require chair approval';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.submission_file_path is not null or new.submission_link is not null then
      raise exception 'Submission proof can only be set when submitting a task';
    end if;

    if v_actor is not null then
      select role, portfolio_id
        into v_actor_role, v_actor_portfolio
      from public.memberships
      where club_id = new.club_id
        and user_id = v_actor
        and active = true;

      if v_actor_role is null then
        raise exception 'You are not an active member of this club';
      end if;

      v_is_chair_actor := v_actor_role = 'chair';
      v_is_lead_actor := v_actor_role = 'lead';
      new.created_by := v_actor;

      if new.status <> 'todo' then
        raise exception 'New tasks must start with status todo';
      end if;

      if not v_is_chair_actor and new.needs_chair_approval then
        raise exception 'Only the chair can require chair approval';
      end if;

      if v_is_chair_actor then
        if new.assignee_id is not null and not public.is_active_user_in_club(new.club_id, new.assignee_id) then
          raise exception 'Assignee must be an active member of this club';
        end if;
      elsif v_is_lead_actor then
        if v_actor_portfolio is null or new.portfolio_id <> v_actor_portfolio then
          raise exception 'Leads can only create tasks in their own portfolio';
        end if;
        if new.assignee_id is not null and not public.is_member_of_portfolio(new.club_id, new.portfolio_id, new.assignee_id) then
          raise exception 'Leads can only assign tasks to active members of their portfolio';
        end if;
      else
        raise exception 'Only the chair or a portfolio lead can create tasks';
      end if;
    end if;

  elsif tg_op = 'UPDATE' then
    -- Immutable identity fields.
    if new.id is distinct from old.id
       or new.club_id is distinct from old.club_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at
    then
      raise exception 'Task identity fields cannot be modified';
    end if;

    v_status_changed := new.status is distinct from old.status;

    if v_status_changed then
      if new.title is distinct from old.title
         or new.description is distinct from old.description
         or new.event_id is distinct from old.event_id
         or new.portfolio_id is distinct from old.portfolio_id
         or new.assignee_id is distinct from old.assignee_id
         or new.due is distinct from old.due
         or new.needs_chair_approval is distinct from old.needs_chair_approval
         or new.blocked_by is distinct from old.blocked_by
      then
        raise exception 'Status transitions cannot change task details';
      end if;

      if v_actor is not null
         and current_setting('app.workflow_transition', true) is distinct from 'on'
      then
        raise exception 'Status changes must use the workflow transition function';
      end if;

      if old.status = 'approved' then
        raise exception 'Approved tasks cannot change status';
      end if;

      if not (
        (old.status = 'todo' and new.status = 'in_progress')
        or (old.status = 'in_progress' and new.status in ('todo', 'submitted'))
        or (old.status = 'changes_requested' and new.status in ('in_progress', 'submitted'))
        or (old.status = 'submitted' and new.status in ('lead_approved', 'approved', 'changes_requested'))
        or (old.status = 'lead_approved' and new.status in ('approved', 'changes_requested'))
      ) then
        raise exception 'Invalid task status transition from % to %', old.status, new.status;
      end if;

      -- A blocked task cannot start or be submitted until its blocker is approved.
      if new.status in ('in_progress', 'submitted') and new.blocked_by is not null then
        select status into v_blocker_status
        from public.tasks
        where id = new.blocked_by;

        if v_blocker_status is distinct from 'approved' then
          raise exception 'This task is blocked until its prerequisite task is approved';
        end if;
      end if;

      if new.status = 'submitted' then
        if coalesce(trim(new.submission_file_path), '') = ''
           and coalesce(trim(new.submission_link), '') = ''
        then
          raise exception 'Submitting a task requires a file or link as proof';
        end if;

        if new.submission_file_path is not null then
          if not public.is_safe_task_storage_path(new.club_id, new.id, new.submission_file_path) then
            raise exception 'Proof file must be inside this task''s storage folder';
          end if;
          if not public.storage_object_exists('task-files', new.submission_file_path) then
            raise exception 'Proof file was not found in task storage';
          end if;
        end if;

        if new.submission_link is not null
           and not public.is_safe_proof_link(new.submission_link)
        then
          raise exception 'Proof link must start with http:// or https://';
        end if;
      end if;

      if new.status = 'changes_requested'
         and trim(coalesce(current_setting('app.workflow_comment', true), '')) = ''
      then
        raise exception 'Requesting changes requires a comment';
      end if;
    end if;

    -- Submission proof fields may only be changed during a transition to submitted.
    if (new.submission_file_path is distinct from old.submission_file_path
        or new.submission_link is distinct from old.submission_link)
       and not (new.status = 'submitted' and new.status is distinct from old.status)
    then
      raise exception 'Submission proof can only be set when submitting a task';
    end if;

    if v_actor is not null then
      select role, portfolio_id
        into v_actor_role, v_actor_portfolio
      from public.memberships
      where club_id = new.club_id
        and user_id = v_actor
        and active = true;

      if v_actor_role is null then
        raise exception 'You are not an active member of this club';
      end if;

      v_is_chair_actor := v_actor_role = 'chair';
      v_is_lead_actor := v_actor_role = 'lead';

      -- Leads and coordinators cannot edit approved tasks.
      if old.status = 'approved' and not v_is_chair_actor then
        raise exception 'Leads and coordinators cannot edit approved tasks';
      end if;

      -- Only the chair can change needs_chair_approval.
      if new.needs_chair_approval is distinct from old.needs_chair_approval
         and not v_is_chair_actor
      then
        raise exception 'Only the chair can change whether chair approval is required';
      end if;

      if v_status_changed then
        -- Only the assignee can submit work.
        if new.status = 'submitted' and old.assignee_id is distinct from v_actor then
          raise exception 'Only the task assignee can submit work';
        end if;

        -- Resuming after changes requested is reserved for the assignee.
        if old.status = 'changes_requested'
           and new.status = 'in_progress'
           and old.assignee_id is distinct from v_actor
        then
          raise exception 'Only the task assignee can resume work after changes are requested';
        end if;

        if old.status = 'todo' and new.status = 'in_progress' then
          if not (
            v_is_chair_actor
            or (v_is_lead_actor and v_actor_portfolio = new.portfolio_id)
            or old.assignee_id = v_actor
          ) then
            raise exception 'You cannot start this task';
          end if;
        end if;

        if old.status = 'in_progress' and new.status = 'todo' then
          if not (
            v_is_chair_actor
            or (v_is_lead_actor and v_actor_portfolio = new.portfolio_id)
            or old.assignee_id = v_actor
          ) then
            raise exception 'You cannot move this task back to todo';
          end if;
        end if;

        if new.status = 'lead_approved' then
          if not new.needs_chair_approval then
            raise exception 'This task does not require chair approval after lead review';
          end if;
          if old.assignee_id = v_actor then
            raise exception 'Nobody can approve their own work';
          end if;
          if not public.is_lead_of_portfolio(new.club_id, new.portfolio_id, v_actor) then
            raise exception 'Only the portfolio lead can approve this task';
          end if;
          if v_assignee_role = 'lead' then
            raise exception 'A lead-owned task goes directly to the chair for approval';
          end if;
        end if;

        if new.status = 'approved' then
          if old.assignee_id = v_actor then
            raise exception 'Nobody can approve their own work';
          end if;

          if old.status = 'lead_approved' then
            if not v_is_chair_actor then
              raise exception 'Only the chair can give final approval after lead approval';
            end if;
          else
            -- Approving directly from submitted.
            if new.needs_chair_approval and v_assignee_role is distinct from 'lead' then
              raise exception 'This task requires lead approval before chair approval';
            end if;

            if v_assignee_role = 'lead' then
              if not v_is_chair_actor then
                raise exception 'A lead-owned task must be approved by the chair';
              end if;
            else
              if not public.is_lead_of_portfolio(new.club_id, new.portfolio_id, v_actor) then
                raise exception 'Only the portfolio lead can approve this task';
              end if;
            end if;
          end if;
        end if;

        if new.status = 'changes_requested' then
          if old.assignee_id = v_actor then
            raise exception 'Nobody can review their own work';
          end if;
          if not (
            v_is_chair_actor
            or public.is_lead_of_portfolio(new.club_id, new.portfolio_id, v_actor)
          ) then
            raise exception 'Only the portfolio lead or chair can request changes';
          end if;
        end if;

        if old.status = 'lead_approved' then
          if not v_is_chair_actor then
            raise exception 'Only the chair can review a lead-approved task';
          end if;
        end if;
      end if;

      if v_is_chair_actor then
        if new.assignee_id is not null
           and new.assignee_id is distinct from old.assignee_id
           and not public.is_active_user_in_club(new.club_id, new.assignee_id)
        then
          raise exception 'Assignee must be an active member of this club';
        end if;
      elsif v_is_lead_actor then
        if v_actor_portfolio is null
           or old.portfolio_id <> v_actor_portfolio
           or new.portfolio_id <> v_actor_portfolio
        then
          raise exception 'Leads can only edit tasks in their own portfolio';
        end if;

        if new.assignee_id is not null
           and new.assignee_id is distinct from old.assignee_id
           and not public.is_member_of_portfolio(new.club_id, new.portfolio_id, new.assignee_id)
        then
          raise exception 'Leads can only assign tasks to active members of their portfolio';
        end if;
      else
        -- Coordinators, treasurers, and other non-chair/non-lead members can only
        -- move their own assigned task through the workflow and supply proof on submit.
        if old.assignee_id is distinct from v_actor then
          raise exception 'You can only update tasks assigned to you';
        end if;

        if new.title is distinct from old.title
           or new.description is distinct from old.description
           or new.event_id is distinct from old.event_id
           or new.portfolio_id is distinct from old.portfolio_id
           or new.assignee_id is distinct from old.assignee_id
           or new.due is distinct from old.due
           or new.needs_chair_approval is distinct from old.needs_chair_approval
           or new.blocked_by is distinct from old.blocked_by
        then
          raise exception 'Assignees can only update their own task status and submission proof';
        end if;
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.validate_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task_club uuid;
  v_actor uuid := auth.uid();
  v_comment text := trim(coalesce(new.comment, ''));
  v_file text := nullif(trim(coalesce(new.file_path, '')), '');
  v_link text := nullif(trim(coalesce(new.link, '')), '');
begin
  select club_id into v_task_club
  from public.tasks
  where id = new.task_id;

  if v_task_club is null then
    raise exception 'Task not found';
  end if;

  new.club_id := v_task_club;
  new.comment := v_comment;
  new.file_path := v_file;
  new.link := v_link;

  if v_file is not null then
    if not public.is_safe_task_storage_path(v_task_club, new.task_id, v_file) then
      raise exception 'Task update file must be inside this task''s storage folder';
    end if;
    if not public.storage_object_exists('task-files', v_file) then
      raise exception 'Task update file was not found in task storage';
    end if;
  end if;

  if v_link is not null and not public.is_safe_proof_link(v_link) then
    raise exception 'Task update link must start with http:// or https://';
  end if;

  if v_actor is not null then
    if new.author_id is distinct from v_actor then
      raise exception 'Author must match the signed-in user';
    end if;

    if not public.can_comment_on_task(new.task_id) then
      raise exception 'You do not have permission to comment on this task';
    end if;

    if new.to_status is not null
       and current_setting('app.workflow_transition', true) is distinct from 'on'
    then
      raise exception 'Status updates must use the workflow transition function';
    end if;
  end if;

  -- Require either a non-empty comment or a status transition.
  if v_comment = '' and new.to_status is null then
    raise exception 'Comment cannot be empty';
  end if;

  if new.to_status = 'changes_requested' and v_comment = '' then
    raise exception 'Requesting changes requires a comment';
  end if;

  if new.to_status = 'submitted' and v_file is null and v_link is null then
    raise exception 'Submitting a task requires a file or link as proof';
  end if;

  return new;
end;
$$;

create or replace function public.transition_task(
  p_task_id uuid,
  p_to_status text,
  p_comment text default '',
  p_file_path text default null,
  p_link text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.tasks%rowtype;
  v_updated public.tasks%rowtype;
  v_update public.task_updates%rowtype;
  v_comment text := trim(coalesce(p_comment, ''));
  v_file_path text;
  v_link text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_to_status is null or p_to_status not in (
    'todo', 'in_progress', 'submitted', 'lead_approved', 'approved', 'changes_requested'
  ) then
    raise exception 'Invalid task status';
  end if;

  select * into v_task
  from public.tasks
  where id = p_task_id
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  if p_to_status = 'submitted' then
    v_file_path := nullif(trim(coalesce(p_file_path, '')), '');
    v_link := nullif(trim(coalesce(p_link, '')), '');

    if char_length(coalesce(v_file_path, '')) > 500 then
      raise exception 'File path is too long';
    end if;
    if char_length(coalesce(v_link, '')) > 2000 then
      raise exception 'Link is too long';
    end if;
    if v_file_path is null and v_link is null then
      raise exception 'Submitting a task requires a file or link as proof';
    end if;
    if v_file_path is not null then
      if not public.is_safe_task_storage_path(v_task.club_id, v_task.id, v_file_path) then
        raise exception 'Proof file must be inside this task''s storage folder';
      end if;
      if not public.storage_object_exists('task-files', v_file_path) then
        raise exception 'Proof file was not found in task storage';
      end if;
    end if;
    if v_link is not null and not public.is_safe_proof_link(v_link) then
      raise exception 'Proof link must start with http:// or https://';
    end if;
  else
    v_file_path := null;
    v_link := null;
  end if;

  if p_to_status = 'changes_requested' and v_comment = '' then
    raise exception 'Requesting changes requires a comment';
  end if;

  perform set_config('app.workflow_transition', 'on', true);
  perform set_config('app.workflow_comment', v_comment, true);

  update public.tasks
  set status = p_to_status,
      submission_file_path = case
        when p_to_status = 'submitted' then v_file_path
        else submission_file_path
      end,
      submission_link = case
        when p_to_status = 'submitted' then v_link
        else submission_link
      end
  where id = p_task_id
  returning * into v_updated;

  insert into public.task_updates (
    task_id,
    club_id,
    author_id,
    comment,
    file_path,
    link,
    from_status,
    to_status
  )
  values (
    v_task.id,
    v_task.club_id,
    v_actor,
    v_comment,
    v_file_path,
    v_link,
    v_task.status,
    p_to_status
  )
  returning * into v_update;

  return jsonb_build_object(
    'task', to_jsonb(v_updated),
    'update', to_jsonb(v_update)
  );
end;
$$;

revoke all on function public.transition_task(uuid, text, text, text, text) from public;
revoke all on function public.transition_task(uuid, text, text, text, text) from anon;
grant execute on function public.transition_task(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Payment batch and payment claim validation
-- ---------------------------------------------------------------------------

create or replace function public.validate_payment_batch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_event_club uuid;
begin
  new.label := trim(coalesce(new.label, ''));
  new.sheet_path := trim(coalesce(new.sheet_path, ''));

  select club_id into v_event_club
  from public.events
  where id = new.event_id;

  if v_event_club is null or v_event_club <> new.club_id then
    raise exception 'Event does not belong to this club';
  end if;

  if not public.is_safe_payment_storage_path(new.club_id, new.sheet_path, 'sheet') then
    raise exception 'Claims sheet path must be inside your club''s payment-batches sheet folder';
  end if;

  if tg_op = 'INSERT' then
    if not public.storage_object_exists('payment-files', new.sheet_path) then
      raise exception 'Claims sheet file was not found in payment storage';
    end if;

    if v_actor is not null then
      if not public.can_view_payments_for_club(new.club_id) then
        raise exception 'Only the chair or treasurer can upload payment batches';
      end if;
      new.uploaded_by := v_actor;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.club_id is distinct from old.club_id
       or new.event_id is distinct from old.event_id
       or new.sheet_path is distinct from old.sheet_path
       or new.uploaded_by is distinct from old.uploaded_by
       or new.created_at is distinct from old.created_at
    then
      raise exception 'Payment batch identity fields cannot be modified';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_payment_permissions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.payment_batches%rowtype;
begin
  select * into v_batch
  from public.payment_batches
  where id = new.batch_id;

  if not found then
    raise exception 'Payment batch not found';
  end if;

  if v_batch.club_id <> new.club_id then
    raise exception 'Payment must belong to the same club as its batch';
  end if;

  new.name := trim(coalesce(new.name, ''));
  new.utr := trim(coalesce(new.utr, ''));
  new.screenshot_file := trim(coalesce(new.screenshot_file, ''));
  new.ocr_note := trim(coalesce(new.ocr_note, ''));
  new.reason := trim(coalesce(new.reason, ''));

  if new.screenshot_path is not null then
    new.screenshot_path := nullif(trim(new.screenshot_path), '');
  end if;
  if new.screenshot_path is not null then
    if not public.is_safe_payment_storage_path(new.club_id, new.screenshot_path, 'screenshots') then
      raise exception 'Screenshot path must be inside your club''s payment-batches screenshots folder';
    end if;
    if split_part(new.screenshot_path, '/', 3) <> split_part(v_batch.sheet_path, '/', 3) then
      raise exception 'Screenshot must belong to the same payment batch folder as the claims sheet';
    end if;
    if tg_op = 'INSERT'
       and not public.storage_object_exists('payment-files', new.screenshot_path)
    then
      raise exception 'Screenshot file was not found in payment storage';
    end if;
  end if;

  if new.screenshot_hash is not null then
    new.screenshot_hash := lower(trim(new.screenshot_hash));
    if new.screenshot_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'Screenshot hash must be a SHA-256 hex digest';
    end if;
  end if;

  if tg_op = 'INSERT' then
    -- Automatic status is always needs_review until the match RPC runs.
    new.status := 'needs_review';
    if new.reason = '' then
      new.reason := 'Awaiting matching.';
    end if;
    new.reviewed_by := null;
    new.reviewed_at := null;

    if v_actor is not null then
      if not public.can_view_payments_for_club(new.club_id) then
        raise exception 'Only the chair or treasurer can add payment claims';
      end if;
      if v_batch.uploaded_by is distinct from v_actor then
        raise exception 'Payment batch uploader must match the signed-in user';
      end if;
    end if;

    new.updated_at := now();
    return new;
  end if;

  -- Updates are only allowed from payment verification RPCs.
  if current_setting('app.payment_write', true) is distinct from 'on' then
    raise exception 'Payment updates must use the payment verification functions';
  end if;

  if new.id is distinct from old.id
     or new.club_id is distinct from old.club_id
     or new.batch_id is distinct from old.batch_id
     or new.line_no is distinct from old.line_no
     or new.name is distinct from old.name
     or new.utr is distinct from old.utr
     or new.amount is distinct from old.amount
     or new.screenshot_file is distinct from old.screenshot_file
     or new.screenshot_path is distinct from old.screenshot_path
     or new.screenshot_hash is distinct from old.screenshot_hash
     or new.ocr_readable is distinct from old.ocr_readable
     or new.ocr_utr is distinct from old.ocr_utr
     or new.ocr_amount is distinct from old.ocr_amount
     or new.ocr_confidence is distinct from old.ocr_confidence
     or new.ocr_note is distinct from old.ocr_note
     or new.created_at is distinct from old.created_at
  then
    raise exception 'Payment claim details cannot be modified after upload';
  end if;

  if char_length(new.reason) > 1000 then
    raise exception 'Payment reason must be 1000 characters or fewer';
  end if;

  if new.reviewed_by is not null
     and new.reviewed_by is distinct from old.reviewed_by
  then
    if v_actor is not null and new.reviewed_by <> v_actor then
      raise exception 'Reviewer must match the signed-in user';
    end if;
    if v_batch.uploaded_by is not null and new.reviewed_by = v_batch.uploaded_by then
      raise exception 'Nobody can review their own payment claim';
    end if;
  end if;

  if current_setting('app.payment_review', true) = 'on'
     and char_length(trim(new.reason)) = 0
  then
    raise exception 'A manual review reason is required';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Statement rows are immutable after upload: direct updates may not alter the
-- UTR, amount, date, event, or uploader, and the original uploader is preserved.
create or replace function public.validate_statement_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_event_club uuid;
begin
  new.utr := trim(coalesce(new.utr, ''));

  select club_id into v_event_club
  from public.events
  where id = new.event_id;

  if v_event_club is null or v_event_club <> new.club_id then
    raise exception 'Event does not belong to this club';
  end if;

  if v_actor is not null then
    if not public.can_view_payments_for_club(new.club_id) then
      raise exception 'Only the chair or treasurer can save bank statement rows';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if v_actor is not null then
      new.uploaded_by := v_actor;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.club_id is distinct from old.club_id
       or new.event_id is distinct from old.event_id
       or new.utr is distinct from old.utr
       or new.amount is distinct from old.amount
       or new.date is distinct from old.date
       or new.uploaded_by is distinct from old.uploaded_by
       or new.created_at is distinct from old.created_at
    then
      raise exception 'Statement rows cannot be modified after upload';
    end if;
    new.uploaded_by := old.uploaded_by;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Statement rows are append-only: remove the direct client delete policy.
drop policy if exists statement_rows_delete_viewer on public.statement_rows;

create or replace function public.create_payment_batch(
  p_event_id uuid,
  p_label text,
  p_sheet_path text,
  p_claims jsonb,
  p_statement_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_batch public.payment_batches%rowtype;
  v_payment public.payments%rowtype;
  v_claim jsonb;
  v_ord bigint;
  v_row jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_label text := trim(coalesce(p_label, ''));
  v_sheet_path text := trim(coalesce(p_sheet_path, ''));
  v_statement_count integer := 0;
  v_screenshot_path text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  -- Resolve the club from the requested event instead of guessing from memberships.
  select club_id into v_club_id
  from public.events
  where id = p_event_id;

  if v_club_id is null then
    raise exception 'Event not found in your club';
  end if;

  if not public.can_view_payments_for_club(v_club_id) then
    raise exception 'Only the chair or treasurer can upload payment batches';
  end if;

  if not public.is_safe_payment_storage_path(v_club_id, v_sheet_path, 'sheet') then
    raise exception 'Claims sheet path must be inside your club''s payment-batches sheet folder';
  end if;

  if not public.storage_object_exists('payment-files', v_sheet_path) then
    raise exception 'Claims sheet file was not found in payment storage';
  end if;

  if char_length(v_label) > 120 then
    raise exception 'Batch label must be 120 characters or fewer';
  end if;

  if p_claims is null
     or jsonb_typeof(p_claims) <> 'array'
     or jsonb_array_length(p_claims) = 0
  then
    raise exception 'At least one payment claim is required';
  end if;

  if jsonb_array_length(p_claims) > 2000 then
    raise exception 'Too many payment claims in one batch';
  end if;

  if p_statement_rows is null or jsonb_typeof(p_statement_rows) <> 'array' then
    raise exception 'Statement rows must be an array';
  end if;

  if jsonb_array_length(p_statement_rows) > 5000 then
    raise exception 'Too many statement rows in one upload';
  end if;

  insert into public.payment_batches (club_id, event_id, label, sheet_path, uploaded_by)
  values (v_club_id, p_event_id, v_label, v_sheet_path, v_actor)
  returning * into v_batch;

  for v_claim, v_ord in
    select elem, ord
    from jsonb_array_elements(p_claims) with ordinality as x(elem, ord)
  loop
    v_screenshot_path := nullif(
      trim(coalesce(v_claim ->> 'screenshotPath', v_claim ->> 'screenshot_path', '')),
      ''
    );

    if v_screenshot_path is not null then
      if not public.is_safe_payment_storage_path(v_club_id, v_screenshot_path, 'screenshots') then
        raise exception 'Screenshot path must be inside your club''s payment-batches screenshots folder';
      end if;
      if split_part(v_screenshot_path, '/', 3) <> split_part(v_sheet_path, '/', 3) then
        raise exception 'Screenshot must belong to the same payment batch folder as the claims sheet';
      end if;
      if not public.storage_object_exists('payment-files', v_screenshot_path) then
        raise exception 'Screenshot file was not found in payment storage';
      end if;
    end if;

    insert into public.payments (
      club_id,
      batch_id,
      line_no,
      name,
      utr,
      amount,
      screenshot_file,
      screenshot_path,
      screenshot_hash,
      ocr_readable,
      ocr_utr,
      ocr_amount,
      ocr_confidence,
      ocr_note,
      status,
      reason
    )
    values (
      v_club_id,
      v_batch.id,
      v_ord::integer,
      trim(coalesce(v_claim ->> 'name', '')),
      trim(coalesce(v_claim ->> 'utr', '')),
      (v_claim ->> 'amount')::numeric(14, 2),
      trim(coalesce(v_claim ->> 'screenshotFile', v_claim ->> 'screenshot_file', '')),
      v_screenshot_path,
      nullif(lower(trim(coalesce(v_claim ->> 'screenshotHash', v_claim ->> 'screenshot_hash', ''))), ''),
      coalesce(
        (v_claim ->> 'ocrReadable')::boolean,
        (v_claim ->> 'ocr_readable')::boolean,
        false
      ),
      nullif(trim(coalesce(v_claim ->> 'ocrUtr', v_claim ->> 'ocr_utr', '')), ''),
      nullif(trim(coalesce(v_claim ->> 'ocrAmount', v_claim ->> 'ocr_amount', '')), '')::numeric(14, 2),
      nullif(trim(coalesce(v_claim ->> 'ocrConfidence', v_claim ->> 'ocr_confidence', '')), '')::numeric(5, 2),
      coalesce(trim(coalesce(v_claim ->> 'ocrNote', v_claim ->> 'ocr_note', '')), ''),
      'needs_review',
      'Awaiting matching.'
    )
    returning * into v_payment;

    v_payments := v_payments || jsonb_build_array(to_jsonb(v_payment));
  end loop;

  for v_row in
    select elem from jsonb_array_elements(p_statement_rows) as x(elem)
  loop
    insert into public.statement_rows (
      club_id,
      event_id,
      utr,
      amount,
      date,
      uploaded_by
    )
    values (
      v_club_id,
      p_event_id,
      trim(coalesce(v_row ->> 'utr', '')),
      (v_row ->> 'amount')::numeric(14, 2),
      (v_row ->> 'date')::date,
      v_actor
    )
    -- Existing statement rows are immutable; re-uploading does not rewrite them.
    on conflict (event_id, utr) do nothing;

    v_statement_count := v_statement_count + 1;
  end loop;

  return jsonb_build_object(
    'batch', to_jsonb(v_batch),
    'payments', v_payments,
    'statement_row_count', v_statement_count
  );
end;
$$;

revoke all on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) from public;
revoke all on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) from anon;
grant execute on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) to authenticated;
