-- Phase 3a: Core schema, RLS, atomic RPCs, and role-change audit logging.
-- Run this script in the Supabase SQL editor.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.portfolios (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create unique index if not exists portfolios_club_lower_name_idx
  on public.portfolios (club_id, lower(trim(name)));

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  portfolio_id uuid references public.portfolios (id) on delete set null,
  role text not null check (role in ('chair', 'lead', 'treasurer', 'coordinator')),
  position text not null default '' check (char_length(position) <= 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (club_id, user_id)
);

-- At most one active chair per club.
create unique index if not exists memberships_one_active_chair_idx
  on public.memberships (club_id)
  where role = 'chair' and active = true;

-- At most one active lead per portfolio.
create unique index if not exists memberships_one_active_lead_idx
  on public.memberships (portfolio_id)
  where role = 'lead' and active = true and portfolio_id is not null;

create index if not exists memberships_user_active_idx
  on public.memberships (user_id)
  where active = true;

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  portfolio_id uuid references public.portfolios (id) on delete set null,
  -- Chair role cannot be granted via invite; use transfer_chair instead.
  role text not null check (role in ('lead', 'treasurer', 'coordinator')),
  position text not null default '' check (char_length(position) <= 100),
  token_hash text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists invites_club_idx on public.invites (club_id, created_at desc);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_log_club_created_idx
  on public.activity_log (club_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER to avoid RLS recursion)
-- ---------------------------------------------------------------------------

create or replace function public.is_club_member(p_club_id uuid)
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
      and m.user_id = auth.uid()
      and m.active = true
  );
$$;

create or replace function public.is_club_chair(p_club_id uuid)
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
      and m.user_id = auth.uid()
      and m.role = 'chair'
      and m.active = true
  );
$$;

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
    join public.memberships theirs on theirs.club_id = mine.club_id
    where mine.user_id = auth.uid()
      and mine.active = true
      and theirs.user_id = p_other_user_id
  );
$$;

revoke all on function public.is_club_member(uuid) from public;
revoke all on function public.is_club_chair(uuid) from public;
revoke all on function public.has_shared_club(uuid) from public;
grant execute on function public.is_club_member(uuid) to authenticated;
grant execute on function public.is_club_chair(uuid) to authenticated;
grant execute on function public.has_shared_club(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers: profile sync, membership validation, self-role guard, audit log
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_name text;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  v_name := trim(coalesce(new.raw_user_meta_data ->> 'name', ''));
  if v_name = '' and v_email <> '' then
    v_name := split_part(v_email, '@', 1);
  end if;

  insert into public.profiles (id, name, email)
  values (new.id, v_name, v_email)
  on conflict (id) do update
    set email = excluded.email,
        name = case
          when excluded.name <> '' then excluded.name
          else public.profiles.name
        end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_email_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
      set email = lower(trim(new.email))
      where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_updated();

-- Backfill profiles for any users that already existed before running this migration.
insert into public.profiles (id, name, email)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
    split_part(lower(trim(coalesce(u.email, ''))), '@', 1)
  ),
  lower(trim(coalesce(u.email, '')))
from auth.users u
where u.email is not null
on conflict (id) do nothing;

create or replace function public.validate_membership_portfolio()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_portfolio_club uuid;
begin
  if new.portfolio_id is not null then
    select club_id into v_portfolio_club
    from public.portfolios
    where id = new.portfolio_id;

    if v_portfolio_club is null or v_portfolio_club <> new.club_id then
      raise exception 'Portfolio does not belong to this club';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validate_membership_portfolio on public.memberships;
create trigger trg_validate_membership_portfolio
  before insert or update on public.memberships
  for each row execute function public.validate_membership_portfolio();

create or replace function public.prevent_self_role_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Block users from changing their own role, active status, club, or user binding.
  -- Only the audited transfer_chair RPC sets app.allow_chair_transfer = 'on'.
  if auth.uid() is not null
     and old.user_id = auth.uid()
     and current_setting('app.allow_chair_transfer', true) is distinct from 'on'
     and (
       new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.club_id is distinct from old.club_id
       or new.user_id is distinct from old.user_id
     )
  then
    raise exception 'Users cannot change their own role';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prevent_self_role_change on public.memberships;
create trigger trg_prevent_self_role_change
  before update on public.memberships
  for each row execute function public.prevent_self_role_change();

create or replace function public.log_membership_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_target_email text;
begin
  v_actor := coalesce(
    auth.uid(),
    nullif(current_setting('app.actor_id', true), '')::uuid
  );

  select email into v_target_email
  from public.profiles
  where id = new.user_id;

  if tg_op = 'INSERT' then
    insert into public.activity_log (club_id, actor_id, action, target, metadata)
    values (
      new.club_id,
      v_actor,
      'member_joined',
      coalesce(v_target_email, new.user_id::text),
      jsonb_build_object(
        'user_id', new.user_id,
        'role', new.role,
        'position', new.position,
        'portfolio_id', new.portfolio_id,
        'active', new.active
      )
    );
  elsif tg_op = 'UPDATE' and (
    new.role is distinct from old.role
    or new.active is distinct from old.active
    or new.portfolio_id is distinct from old.portfolio_id
  ) then
    insert into public.activity_log (club_id, actor_id, action, target, metadata)
    values (
      new.club_id,
      v_actor,
      'role_changed',
      coalesce(v_target_email, new.user_id::text),
      jsonb_build_object(
        'user_id', new.user_id,
        'from_role', old.role,
        'to_role', new.role,
        'from_active', old.active,
        'to_active', new.active,
        'from_portfolio_id', old.portfolio_id,
        'to_portfolio_id', new.portfolio_id,
        'position', new.position
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_log_membership_role_change on public.memberships;
create trigger trg_log_membership_role_change
  after insert or update on public.memberships
  for each row execute function public.log_membership_role_change();

create or replace function public.validate_invite_portfolio()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_portfolio_club uuid;
begin
  new.email := lower(trim(new.email));

  if new.portfolio_id is not null then
    select club_id into v_portfolio_club
    from public.portfolios
    where id = new.portfolio_id;

    if v_portfolio_club is null or v_portfolio_club <> new.club_id then
      raise exception 'Portfolio does not belong to this club';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_invite_portfolio on public.invites;
create trigger trg_validate_invite_portfolio
  before insert or update on public.invites
  for each row execute function public.validate_invite_portfolio();

-- ---------------------------------------------------------------------------
-- Row-Level Security (enabled on every table)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.clubs enable row level security;
alter table public.portfolios enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;
alter table public.activity_log enable row level security;

-- Column-level restriction: users may only update their own display name.
revoke update on public.profiles from authenticated;
grant update (name) on public.profiles to authenticated;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.has_shared_club(id));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists clubs_select_member on public.clubs;
create policy clubs_select_member on public.clubs
  for select to authenticated
  using (public.is_club_member(id));

drop policy if exists clubs_update_chair on public.clubs;
create policy clubs_update_chair on public.clubs
  for update to authenticated
  using (public.is_club_chair(id))
  with check (public.is_club_chair(id));

drop policy if exists portfolios_select_member on public.portfolios;
create policy portfolios_select_member on public.portfolios
  for select to authenticated
  using (public.is_club_member(club_id));

drop policy if exists portfolios_insert_chair on public.portfolios;
create policy portfolios_insert_chair on public.portfolios
  for insert to authenticated
  with check (public.is_club_chair(club_id));

drop policy if exists portfolios_update_chair on public.portfolios;
create policy portfolios_update_chair on public.portfolios
  for update to authenticated
  using (public.is_club_chair(club_id))
  with check (public.is_club_chair(club_id));

drop policy if exists portfolios_delete_chair on public.portfolios;
create policy portfolios_delete_chair on public.portfolios
  for delete to authenticated
  using (public.is_club_chair(club_id));

drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships
  for select to authenticated
  using (user_id = auth.uid() or public.is_club_member(club_id));

-- No direct client INSERT/UPDATE/DELETE policies on memberships:
-- role mutations go exclusively through audited SECURITY DEFINER RPCs.

drop policy if exists invites_select_chair on public.invites;
create policy invites_select_chair on public.invites
  for select to authenticated
  using (public.is_club_chair(club_id));

drop policy if exists invites_insert_chair on public.invites;
create policy invites_insert_chair on public.invites
  for insert to authenticated
  with check (public.is_club_chair(club_id));

drop policy if exists invites_delete_chair on public.invites;
create policy invites_delete_chair on public.invites
  for delete to authenticated
  using (public.is_club_chair(club_id));

drop policy if exists activity_log_select_chair on public.activity_log;
create policy activity_log_select_chair on public.activity_log
  for select to authenticated
  using (public.is_club_chair(club_id));

-- ---------------------------------------------------------------------------
-- Audited RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_club(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_name text := trim(coalesce(p_name, ''));
  v_club_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_clean_name) < 2 or char_length(v_clean_name) > 100 then
    raise exception 'Club name must be between 2 and 100 characters';
  end if;

  if exists (
    select 1 from public.memberships
    where user_id = v_user_id and active = true
  ) then
    raise exception 'You already belong to a club';
  end if;

  -- Ensure profile exists even if user signed up before migration ran.
  insert into public.profiles (id, name, email)
  select
    u.id,
    coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
      split_part(lower(trim(coalesce(u.email, ''))), '@', 1)
    ),
    lower(trim(coalesce(u.email, '')))
  from auth.users u
  where u.id = v_user_id
  on conflict (id) do nothing;

  insert into public.clubs (name, created_by)
  values (v_clean_name, v_user_id)
  returning id into v_club_id;

  insert into public.memberships (club_id, user_id, portfolio_id, role, position, active)
  values (v_club_id, v_user_id, null, 'chair', 'Club Chair', true);

  insert into public.activity_log (club_id, actor_id, action, target, metadata)
  values (
    v_club_id,
    v_user_id,
    'club_created',
    v_clean_name,
    jsonb_build_object('club_id', v_club_id)
  );

  return v_club_id;
end;
$$;

create or replace function public.replace_portfolio_lead(
  p_club_id uuid,
  p_portfolio_id uuid,
  p_new_lead_user_id uuid,
  p_position text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_position text := trim(coalesce(p_position, ''));
  v_portfolio_name text;
  v_target public.memberships%rowtype;
  v_current_lead public.memberships%rowtype;
begin
  if not public.is_club_chair(p_club_id) then
    raise exception 'Only the chair can replace a portfolio lead';
  end if;

  select name into v_portfolio_name
  from public.portfolios
  where id = p_portfolio_id and club_id = p_club_id;

  if v_portfolio_name is null then
    raise exception 'Portfolio not found in this club';
  end if;

  select * into v_target
  from public.memberships
  where club_id = p_club_id
    and user_id = p_new_lead_user_id
    and active = true
  for update;

  if not found then
    raise exception 'Selected member is not active in this club';
  end if;

  if v_target.role = 'chair' then
    raise exception 'Use transfer chair to change the chair role';
  end if;

  select * into v_current_lead
  from public.memberships
  where club_id = p_club_id
    and portfolio_id = p_portfolio_id
    and role = 'lead'
    and active = true
  for update;

  if found and v_current_lead.user_id <> p_new_lead_user_id then
    update public.memberships
    set role = 'coordinator',
        position = case
          when position = '' then 'Coordinator'
          else position
        end
    where id = v_current_lead.id;
  end if;

  update public.memberships
  set role = 'lead',
      portfolio_id = p_portfolio_id,
      position = case
        when v_clean_position <> '' then v_clean_position
        when position <> '' then position
        else v_portfolio_name || ' Lead'
      end
  where id = v_target.id;
end;
$$;

create or replace function public.transfer_chair(
  p_club_id uuid,
  p_new_chair_user_id uuid,
  p_former_chair_role text default 'coordinator'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_target public.memberships%rowtype;
  v_new_chair_email text;
begin
  if not public.is_club_chair(p_club_id) then
    raise exception 'Only the current chair can transfer the chair role';
  end if;

  if p_new_chair_user_id = v_actor then
    raise exception 'You are already the chair';
  end if;

  if p_former_chair_role not in ('coordinator', 'treasurer') then
    raise exception 'Former chair role must be coordinator or treasurer';
  end if;

  select * into v_target
  from public.memberships
  where club_id = p_club_id
    and user_id = p_new_chair_user_id
    and active = true
  for update;

  if not found then
    raise exception 'Selected member is not active in this club';
  end if;

  perform set_config('app.allow_chair_transfer', 'on', true);

  -- Demote current chair first so the single-chair unique index stays satisfied.
  update public.memberships
  set role = p_former_chair_role,
      portfolio_id = null,
      position = case
        when p_former_chair_role = 'treasurer' then 'Treasurer'
        else 'Former Chair'
      end
  where club_id = p_club_id
    and user_id = v_actor
    and role = 'chair'
    and active = true;

  update public.memberships
  set role = 'chair',
      portfolio_id = null,
      position = 'Club Chair'
  where id = v_target.id;

  select email into v_new_chair_email
  from public.profiles
  where id = p_new_chair_user_id;

  insert into public.activity_log (club_id, actor_id, action, target, metadata)
  values (
    p_club_id,
    v_actor,
    'chair_transferred',
    coalesce(v_new_chair_email, p_new_chair_user_id::text),
    jsonb_build_object(
      'from_user_id', v_actor,
      'to_user_id', p_new_chair_user_id,
      'former_chair_role', p_former_chair_role
    )
  );
end;
$$;

-- Server-only atomic invite acceptance (granted ONLY to service_role).
create or replace function public.accept_club_invite(
  p_token_hash text,
  p_user_id uuid,
  p_user_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.invites%rowtype;
  v_clean_email text := lower(trim(coalesce(p_user_email, '')));
  v_existing_other_club uuid;
  v_existing_role text;
  v_club_name text;
begin
  if p_user_id is null or v_clean_email = '' then
    raise exception 'Authentication required';
  end if;

  select * into v_invite
  from public.invites
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'Invite not found';
  end if;

  if v_invite.used_at is not null then
    raise exception 'Invite has already been used';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'Invite has expired';
  end if;

  if lower(trim(v_invite.email)) <> v_clean_email then
    raise exception 'Signed-in email does not match the invited email';
  end if;

  select club_id into v_existing_other_club
  from public.memberships
  where user_id = p_user_id
    and active = true
    and club_id <> v_invite.club_id
  limit 1;

  if v_existing_other_club is not null then
    raise exception 'Your account already belongs to another club';
  end if;

  select role into v_existing_role
  from public.memberships
  where club_id = v_invite.club_id
    and user_id = p_user_id
    and active = true;

  if v_existing_role = 'chair' then
    raise exception 'The chair cannot change their own role with an invite';
  end if;

  perform set_config('app.actor_id', coalesce(v_invite.created_by, p_user_id)::text, true);

  -- Ensure profile row exists.
  insert into public.profiles (id, name, email)
  select
    u.id,
    coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
      split_part(v_clean_email, '@', 1)
    ),
    v_clean_email
  from auth.users u
  where u.id = p_user_id
  on conflict (id) do update set email = excluded.email;

  -- If accepting a lead invite for a portfolio that already has a lead, demote the previous lead.
  if v_invite.role = 'lead' and v_invite.portfolio_id is not null then
    update public.memberships
    set role = 'coordinator'
    where club_id = v_invite.club_id
      and portfolio_id = v_invite.portfolio_id
      and role = 'lead'
      and active = true
      and user_id <> p_user_id;
  end if;

  insert into public.memberships (club_id, user_id, portfolio_id, role, position, active)
  values (
    v_invite.club_id,
    p_user_id,
    v_invite.portfolio_id,
    v_invite.role,
    v_invite.position,
    true
  )
  on conflict (club_id, user_id) do update
    set portfolio_id = excluded.portfolio_id,
        role = excluded.role,
        position = excluded.position,
        active = true;

  update public.invites
  set used_at = now(),
      used_by = p_user_id
  where id = v_invite.id;

  select name into v_club_name
  from public.clubs
  where id = v_invite.club_id;

  insert into public.activity_log (club_id, actor_id, action, target, metadata)
  values (
    v_invite.club_id,
    p_user_id,
    'invite_accepted',
    v_clean_email,
    jsonb_build_object(
      'invite_id', v_invite.id,
      'role', v_invite.role,
      'position', v_invite.position,
      'portfolio_id', v_invite.portfolio_id
    )
  );

  return jsonb_build_object(
    'club_id', v_invite.club_id,
    'club_name', v_club_name,
    'role', v_invite.role,
    'position', v_invite.position,
    'portfolio_id', v_invite.portfolio_id
  );
end;
$$;

revoke all on function public.create_club(text) from public;
grant execute on function public.create_club(text) to authenticated;

revoke all on function public.replace_portfolio_lead(uuid, uuid, uuid, text) from public;
grant execute on function public.replace_portfolio_lead(uuid, uuid, uuid, text) to authenticated;

revoke all on function public.transfer_chair(uuid, uuid, text) from public;
grant execute on function public.transfer_chair(uuid, uuid, text) to authenticated;

revoke all on function public.accept_club_invite(text, uuid, text) from public;
revoke all on function public.accept_club_invite(text, uuid, text) from anon;
revoke all on function public.accept_club_invite(text, uuid, text) from authenticated;
grant execute on function public.accept_club_invite(text, uuid, text) to service_role;
