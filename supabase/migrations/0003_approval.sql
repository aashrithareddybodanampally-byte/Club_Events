-- Phase 4a: Approval workflow, handoff lock/unlock, proof storage, and strict database enforcement.
-- Run this script in the Supabase SQL editor AFTER 0002_tasks.sql.

-- ---------------------------------------------------------------------------
-- Schema additions for proof and handoff
-- ---------------------------------------------------------------------------

alter table public.tasks
  add column if not exists submission_file_path text;

alter table public.tasks
  add column if not exists submission_link text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_submission_file_path_len'
      and conrelid = 'public.tasks'::regclass
  ) then
    alter table public.tasks
      add constraint tasks_submission_file_path_len
      check (submission_file_path is null or char_length(submission_file_path) <= 500);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'tasks_submission_link_len'
      and conrelid = 'public.tasks'::regclass
  ) then
    alter table public.tasks
      add constraint tasks_submission_link_len
      check (submission_link is null or char_length(submission_link) <= 2000);
  end if;
end;
$$;

alter table public.task_updates
  add column if not exists link text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'task_updates_link_len'
      and conrelid = 'public.task_updates'::regclass
  ) then
    alter table public.task_updates
      add constraint task_updates_link_len
      check (link is null or char_length(link) <= 2000);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private storage bucket and club-scoped storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-files',
  'task-files',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_access_club_storage_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_first text;
begin
  v_first := (storage.foldername(p_name))[1];
  if v_first is null
     or v_first !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    return false;
  end if;

  return public.is_club_member(v_first::uuid);
end;
$$;

revoke all on function public.can_access_club_storage_path(text) from public;
grant execute on function public.can_access_club_storage_path(text) to authenticated;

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
    and public.can_access_club_storage_path(name)
  );

drop policy if exists task_files_update_member on storage.objects;
create policy task_files_update_member on storage.objects
  for update to authenticated
  using (
    bucket_id = 'task-files'
    and public.can_access_club_storage_path(name)
  )
  with check (
    bucket_id = 'task-files'
    and public.can_access_club_storage_path(name)
  );

drop policy if exists task_files_delete_member on storage.objects;
create policy task_files_delete_member on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-files'
    and public.can_access_club_storage_path(name)
  );

-- ---------------------------------------------------------------------------
-- Workflow helper functions
-- ---------------------------------------------------------------------------

create or replace function public.is_lead_of_portfolio(
  p_club_id uuid,
  p_portfolio_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.club_id = p_club_id
      and m.portfolio_id = p_portfolio_id
      and m.user_id = p_user_id
      and m.role = 'lead'
      and m.active = true
  );
$$;

create or replace function public.would_create_dependency_cycle(
  p_task_id uuid,
  p_blocked_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with recursive chain(id, blocked_by, visited) as (
    select t.id, t.blocked_by, array[t.id]
    from public.tasks t
    where t.id = p_blocked_by
    union all
    select t.id, t.blocked_by, c.visited || t.id
    from public.tasks t
    join chain c on t.id = c.blocked_by
    where not (t.id = any(c.visited))
  )
  select exists (select 1 from chain where id = p_task_id);
$$;

revoke all on function public.is_lead_of_portfolio(uuid, uuid, uuid) from public;
revoke all on function public.would_create_dependency_cycle(uuid, uuid) from public;
grant execute on function public.is_lead_of_portfolio(uuid, uuid, uuid) to authenticated;
grant execute on function public.would_create_dependency_cycle(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Replace Phase 3b task permission trigger with Phase 4a workflow enforcement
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

drop trigger if exists trg_enforce_task_permissions on public.tasks;
create trigger trg_enforce_task_permissions
  before insert or update on public.tasks
  for each row execute function public.enforce_task_permissions();

-- ---------------------------------------------------------------------------
-- Replace Phase 3b task_updates validation trigger
-- ---------------------------------------------------------------------------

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

drop trigger if exists trg_validate_task_update on public.task_updates;
create trigger trg_validate_task_update
  before insert on public.task_updates
  for each row execute function public.validate_task_update();

-- ---------------------------------------------------------------------------
-- Atomic workflow transition RPC
-- ---------------------------------------------------------------------------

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
