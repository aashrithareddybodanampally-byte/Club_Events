-- Phase 3b: Events, tasks, task_updates, RLS, and strict permission triggers.
-- Run this script in the Supabase SQL editor AFTER 0001_core.sql.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  date date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists events_club_date_idx
  on public.events (club_id, date asc nulls last, created_at desc);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  portfolio_id uuid not null references public.portfolios (id) on delete restrict,
  assignee_id uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(trim(title)) between 2 and 140),
  description text not null default '' check (char_length(description) <= 2000),
  due date,
  status text not null default 'todo'
    check (status in ('todo', 'in_progress', 'submitted', 'lead_approved', 'approved', 'changes_requested')),
  needs_chair_approval boolean not null default false,
  blocked_by uuid references public.tasks (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (blocked_by is null or blocked_by <> id)
);

create index if not exists tasks_club_created_idx on public.tasks (club_id, created_at desc);
create index if not exists tasks_event_idx on public.tasks (event_id);
create index if not exists tasks_portfolio_idx on public.tasks (portfolio_id);
create index if not exists tasks_assignee_idx on public.tasks (assignee_id);
create index if not exists tasks_blocked_by_idx on public.tasks (blocked_by);

create table if not exists public.task_updates (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  club_id uuid not null references public.clubs (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  comment text not null default '' check (char_length(comment) <= 2000),
  file_path text,
  from_status text
    check (from_status is null or from_status in ('todo', 'in_progress', 'submitted', 'lead_approved', 'approved', 'changes_requested')),
  to_status text
    check (to_status is null or to_status in ('todo', 'in_progress', 'submitted', 'lead_approved', 'approved', 'changes_requested')),
  created_at timestamptz not null default now()
);

create index if not exists task_updates_task_created_idx
  on public.task_updates (task_id, created_at asc);

create index if not exists task_updates_club_idx
  on public.task_updates (club_id);

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER to avoid RLS recursion)
-- ---------------------------------------------------------------------------

create or replace function public.is_portfolio_lead(p_club_id uuid, p_portfolio_id uuid)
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
      and m.user_id = auth.uid()
      and m.role = 'lead'
      and m.active = true
  );
$$;

create or replace function public.is_member_of_portfolio(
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
      and m.active = true
  );
$$;

create or replace function public.is_active_user_in_club(
  p_club_id uuid,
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
      and m.user_id = p_user_id
      and m.active = true
  );
$$;

create or replace function public.can_comment_on_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    join public.memberships m
      on m.club_id = t.club_id
     and m.user_id = auth.uid()
     and m.active = true
    where t.id = p_task_id
      and (
        m.role = 'chair'
        or (m.role = 'lead' and m.portfolio_id = t.portfolio_id)
        or t.assignee_id = auth.uid()
      )
  );
$$;

revoke all on function public.is_portfolio_lead(uuid, uuid) from public;
revoke all on function public.is_member_of_portfolio(uuid, uuid, uuid) from public;
revoke all on function public.is_active_user_in_club(uuid, uuid) from public;
revoke all on function public.can_comment_on_task(uuid) from public;

grant execute on function public.is_portfolio_lead(uuid, uuid) to authenticated;
grant execute on function public.is_member_of_portfolio(uuid, uuid, uuid) to authenticated;
grant execute on function public.is_active_user_in_club(uuid, uuid) to authenticated;
grant execute on function public.can_comment_on_task(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers: strict club/portfolio/assignee/field enforcement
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

  -- Verify blocked_by task (if set) belongs to club and is not self.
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
  end if;

  -- Enforce role-based permissions when called by an authenticated user.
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

    if tg_op = 'INSERT' then
      new.created_by := v_actor;

      -- Phase 3b: new tasks must start in todo (approval workflow arrives in Phase 4a).
      if new.status <> 'todo' then
        raise exception 'New tasks must start with status todo';
      end if;

      if v_actor_role = 'chair' then
        if new.assignee_id is not null and not public.is_active_user_in_club(new.club_id, new.assignee_id) then
          raise exception 'Assignee must be an active member of this club';
        end if;
      elsif v_actor_role = 'lead' then
        if v_actor_portfolio is null or new.portfolio_id <> v_actor_portfolio then
          raise exception 'Leads can only create tasks in their own portfolio';
        end if;
        if new.assignee_id is not null and not public.is_member_of_portfolio(new.club_id, new.portfolio_id, new.assignee_id) then
          raise exception 'Leads can only assign tasks to active members of their portfolio';
        end if;
      else
        raise exception 'Only the chair or a portfolio lead can create tasks';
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

      -- Phase 3b: restrict status changes strictly to todo <-> in_progress.
      if new.status is distinct from old.status
         and (old.status not in ('todo', 'in_progress') or new.status not in ('todo', 'in_progress'))
      then
        raise exception 'Approval and submit transitions are not enabled until Phase 4a';
      end if;

      if v_actor_role = 'chair' then
        if new.assignee_id is not null
           and new.assignee_id is distinct from old.assignee_id
           and not public.is_active_user_in_club(new.club_id, new.assignee_id)
        then
          raise exception 'Assignee must be an active member of this club';
        end if;

      elsif v_actor_role = 'lead' then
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
        -- Coordinators (and any non-chair / non-lead assignee) can only move their own task
        -- between todo and in_progress. No other field may change.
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
          raise exception 'Coordinators can only change task status between todo and in_progress';
        end if;

        if new.status not in ('todo', 'in_progress') then
          raise exception 'Coordinators can only move tasks between todo and in_progress';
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

create or replace function public.validate_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task_club uuid;
  v_actor uuid := auth.uid();
begin
  select club_id into v_task_club
  from public.tasks
  where id = new.task_id;

  if v_task_club is null then
    raise exception 'Task not found';
  end if;

  new.club_id := v_task_club;

  if v_actor is not null then
    if new.author_id is distinct from v_actor then
      raise exception 'Author must match the signed-in user';
    end if;

    if not public.can_comment_on_task(new.task_id) then
      raise exception 'You do not have permission to comment on this task';
    end if;
  end if;

  -- Phase 3b: no approval or submission status logs yet.
  if (new.from_status is not null and new.from_status not in ('todo', 'in_progress'))
     or (new.to_status is not null and new.to_status not in ('todo', 'in_progress'))
  then
    raise exception 'Approval and submit updates are not enabled until Phase 4a';
  end if;

  -- Require either a non-empty comment or a status transition.
  if trim(coalesce(new.comment, '')) = '' and new.to_status is null then
    raise exception 'Comment cannot be empty';
  end if;

  new.comment := trim(coalesce(new.comment, ''));
  return new;
end;
$$;

drop trigger if exists trg_validate_task_update on public.task_updates;
create trigger trg_validate_task_update
  before insert on public.task_updates
  for each row execute function public.validate_task_update();

-- ---------------------------------------------------------------------------
-- Row-Level Security (enabled on every table)
-- ---------------------------------------------------------------------------

alter table public.events enable row level security;
alter table public.tasks enable row level security;
alter table public.task_updates enable row level security;

-- Events: all active club members can read; only chair can create/update/delete.
drop policy if exists events_select_member on public.events;
create policy events_select_member on public.events
  for select to authenticated
  using (public.is_club_member(club_id));

drop policy if exists events_insert_chair on public.events;
create policy events_insert_chair on public.events
  for insert to authenticated
  with check (public.is_club_chair(club_id));

drop policy if exists events_update_chair on public.events;
create policy events_update_chair on public.events
  for update to authenticated
  using (public.is_club_chair(club_id))
  with check (public.is_club_chair(club_id));

drop policy if exists events_delete_chair on public.events;
create policy events_delete_chair on public.events
  for delete to authenticated
  using (public.is_club_chair(club_id));

-- Tasks: all active club members can read.
-- Chair manages any portfolio; lead manages own portfolio; assignee can update own status (trigger restricts fields).
drop policy if exists tasks_select_member on public.tasks;
create policy tasks_select_member on public.tasks
  for select to authenticated
  using (public.is_club_member(club_id));

drop policy if exists tasks_insert_chair_or_lead on public.tasks;
create policy tasks_insert_chair_or_lead on public.tasks
  for insert to authenticated
  with check (
    public.is_club_chair(club_id)
    or public.is_portfolio_lead(club_id, portfolio_id)
  );

drop policy if exists tasks_update_scoped on public.tasks;
create policy tasks_update_scoped on public.tasks
  for update to authenticated
  using (
    public.is_club_chair(club_id)
    or public.is_portfolio_lead(club_id, portfolio_id)
    or (public.is_club_member(club_id) and assignee_id = auth.uid())
  )
  with check (
    public.is_club_chair(club_id)
    or public.is_portfolio_lead(club_id, portfolio_id)
    or (public.is_club_member(club_id) and assignee_id = auth.uid())
  );

drop policy if exists tasks_delete_chair on public.tasks;
create policy tasks_delete_chair on public.tasks
  for delete to authenticated
  using (public.is_club_chair(club_id));

-- Task updates: all active club members can read; scoped insert (append-only).
drop policy if exists task_updates_select_member on public.task_updates;
create policy task_updates_select_member on public.task_updates
  for select to authenticated
  using (public.is_club_member(club_id));

drop policy if exists task_updates_insert_scoped on public.task_updates;
create policy task_updates_insert_scoped on public.task_updates
  for insert to authenticated
  with check (
    public.is_club_member(club_id)
    and author_id = auth.uid()
    and public.can_comment_on_task(task_id)
  );
