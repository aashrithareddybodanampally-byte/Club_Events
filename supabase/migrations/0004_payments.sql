-- Phase 4b: Payment verification schema, role/self-review guards, private storage, and audit logging.
-- Run this script in the Supabase SQL editor AFTER 0003_approval.sql.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.payment_batches (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null default '' check (char_length(label) <= 120),
  sheet_path text not null check (char_length(sheet_path) between 1 and 500),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists payment_batches_club_created_idx
  on public.payment_batches (club_id, created_at desc);

create index if not exists payment_batches_event_idx
  on public.payment_batches (event_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  batch_id uuid not null references public.payment_batches (id) on delete cascade,
  line_no integer not null default 0 check (line_no >= 0),
  name text not null check (char_length(trim(name)) between 1 and 120),
  utr text not null check (char_length(trim(utr)) between 1 and 120),
  amount numeric(14, 2) not null check (amount >= 0),
  screenshot_file text not null check (char_length(trim(screenshot_file)) between 1 and 255),
  screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 500),
  screenshot_hash text check (
    screenshot_hash is null or screenshot_hash ~ '^[0-9a-f]{64}$'
  ),
  ocr_readable boolean not null default false,
  ocr_utr text check (ocr_utr is null or char_length(ocr_utr) <= 120),
  ocr_amount numeric(14, 2) check (ocr_amount is null or ocr_amount >= 0),
  ocr_confidence numeric(5, 2) check (
    ocr_confidence is null or (ocr_confidence >= 0 and ocr_confidence <= 100)
  ),
  ocr_note text not null default '' check (char_length(ocr_note) <= 500),
  status text not null default 'needs_review'
    check (status in ('verified', 'not_found', 'amount_mismatch', 'duplicate', 'needs_review')),
  reason text not null default '' check (char_length(reason) <= 1000),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payments_batch_created_idx
  on public.payments (batch_id, created_at asc);

create index if not exists payments_club_created_idx
  on public.payments (club_id, created_at desc);

create index if not exists payments_screenshot_hash_idx
  on public.payments (screenshot_hash)
  where screenshot_hash is not null;

create table if not exists public.statement_rows (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  utr text not null check (char_length(trim(utr)) between 1 and 120),
  amount numeric(14, 2) not null check (amount >= 0),
  date date not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists statement_rows_event_utr_idx
  on public.statement_rows (event_id, utr);

create index if not exists statement_rows_club_event_idx
  on public.statement_rows (club_id, event_id);

-- ---------------------------------------------------------------------------
-- Payment role helper
-- ---------------------------------------------------------------------------

create or replace function public.can_view_payments_for_club(p_club_id uuid)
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
      and m.role in ('chair', 'treasurer')
  );
$$;

revoke all on function public.can_view_payments_for_club(uuid) from public;
grant execute on function public.can_view_payments_for_club(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Private storage bucket and chair/treasurer-only storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-files',
  'payment-files',
  false,
  5242880,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'application/csv',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_access_payment_storage_path(p_name text)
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

  return public.can_view_payments_for_club(v_first::uuid);
end;
$$;

revoke all on function public.can_access_payment_storage_path(text) from public;
grant execute on function public.can_access_payment_storage_path(text) to authenticated;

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
    and public.can_access_payment_storage_path(name)
  );

drop policy if exists payment_files_update_viewer on storage.objects;
create policy payment_files_update_viewer on storage.objects
  for update to authenticated
  using (
    bucket_id = 'payment-files'
    and public.can_access_payment_storage_path(name)
  )
  with check (
    bucket_id = 'payment-files'
    and public.can_access_payment_storage_path(name)
  );

drop policy if exists payment_files_delete_viewer on storage.objects;
create policy payment_files_delete_viewer on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'payment-files'
    and public.can_access_payment_storage_path(name)
  );

-- ---------------------------------------------------------------------------
-- Trigger functions: validation, role restrictions, immutable claims, no self-review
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

  if char_length(new.sheet_path) < 1
     or char_length(new.sheet_path) > 500
     or new.sheet_path not like new.club_id::text || '/%'
     or position('..' in new.sheet_path) > 0
  then
    raise exception 'Claims sheet path must be inside your club storage folder';
  end if;

  if tg_op = 'INSERT' then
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

drop trigger if exists trg_validate_payment_batch on public.payment_batches;
create trigger trg_validate_payment_batch
  before insert or update on public.payment_batches
  for each row execute function public.validate_payment_batch();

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
  if new.screenshot_path is not null
     and (
       new.screenshot_path not like new.club_id::text || '/%'
       or position('..' in new.screenshot_path) > 0
     )
  then
    raise exception 'Screenshot path must be inside your club storage folder';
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

drop trigger if exists trg_enforce_payment_permissions on public.payments;
create trigger trg_enforce_payment_permissions
  before insert or update on public.payments
  for each row execute function public.enforce_payment_permissions();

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

  if tg_op = 'UPDATE' then
    if new.club_id is distinct from old.club_id
       or new.event_id is distinct from old.event_id
    then
      raise exception 'Statement row event cannot be modified';
    end if;
  end if;

  if v_actor is not null then
    if not public.can_view_payments_for_club(new.club_id) then
      raise exception 'Only the chair or treasurer can save bank statement rows';
    end if;
    new.uploaded_by := v_actor;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validate_statement_row on public.statement_rows;
create trigger trg_validate_statement_row
  before insert or update on public.statement_rows
  for each row execute function public.validate_statement_row();

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------

alter table public.payment_batches enable row level security;
alter table public.payments enable row level security;
alter table public.statement_rows enable row level security;

-- Payment batches: only chair/treasurer can read or create.
drop policy if exists payment_batches_select_viewer on public.payment_batches;
create policy payment_batches_select_viewer on public.payment_batches
  for select to authenticated
  using (public.can_view_payments_for_club(club_id));

drop policy if exists payment_batches_insert_viewer on public.payment_batches;
create policy payment_batches_insert_viewer on public.payment_batches
  for insert to authenticated
  with check (
    public.can_view_payments_for_club(club_id)
    and uploaded_by = auth.uid()
  );

-- Payments: only chair/treasurer can read or insert; updates go through RPCs.
drop policy if exists payments_select_viewer on public.payments;
create policy payments_select_viewer on public.payments
  for select to authenticated
  using (public.can_view_payments_for_club(club_id));

drop policy if exists payments_insert_viewer on public.payments;
create policy payments_insert_viewer on public.payments
  for insert to authenticated
  with check (public.can_view_payments_for_club(club_id));

-- Statement rows: only chair/treasurer can read, insert, or update (upsert).
drop policy if exists statement_rows_select_viewer on public.statement_rows;
create policy statement_rows_select_viewer on public.statement_rows
  for select to authenticated
  using (public.can_view_payments_for_club(club_id));

drop policy if exists statement_rows_insert_viewer on public.statement_rows;
create policy statement_rows_insert_viewer on public.statement_rows
  for insert to authenticated
  with check (
    public.can_view_payments_for_club(club_id)
    and uploaded_by = auth.uid()
  );

drop policy if exists statement_rows_update_viewer on public.statement_rows;
create policy statement_rows_update_viewer on public.statement_rows
  for update to authenticated
  using (public.can_view_payments_for_club(club_id))
  with check (public.can_view_payments_for_club(club_id));

drop policy if exists statement_rows_delete_viewer on public.statement_rows;
create policy statement_rows_delete_viewer on public.statement_rows
  for delete to authenticated
  using (public.can_view_payments_for_club(club_id));

-- ---------------------------------------------------------------------------
-- Audited RPCs
-- ---------------------------------------------------------------------------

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
  v_event_club uuid;
  v_batch public.payment_batches%rowtype;
  v_payment public.payments%rowtype;
  v_claim jsonb;
  v_ord bigint;
  v_row jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_label text := trim(coalesce(p_label, ''));
  v_sheet_path text := trim(coalesce(p_sheet_path, ''));
  v_statement_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select club_id into v_club_id
  from public.memberships
  where user_id = v_actor
    and active = true
  limit 1;

  if v_club_id is null or not public.can_view_payments_for_club(v_club_id) then
    raise exception 'Only the chair or treasurer can upload payment batches';
  end if;

  select club_id into v_event_club
  from public.events
  where id = p_event_id;

  if v_event_club is null or v_event_club <> v_club_id then
    raise exception 'Event not found in your club';
  end if;

  if char_length(v_sheet_path) < 1
     or char_length(v_sheet_path) > 500
     or v_sheet_path not like v_club_id::text || '/%'
     or position('..' in v_sheet_path) > 0
  then
    raise exception 'Claims sheet path must be inside your club storage folder';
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
      nullif(trim(coalesce(v_claim ->> 'screenshotPath', v_claim ->> 'screenshot_path', '')), ''),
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
    on conflict (event_id, utr) do update
      set amount = excluded.amount,
          date = excluded.date,
          uploaded_by = excluded.uploaded_by,
          updated_at = now();

    v_statement_count := v_statement_count + 1;
  end loop;

  return jsonb_build_object(
    'batch', to_jsonb(v_batch),
    'payments', v_payments,
    'statement_row_count', v_statement_count
  );
end;
$$;

create or replace function public.apply_payment_match(
  p_batch_id uuid,
  p_results jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.payment_batches%rowtype;
  v_item jsonb;
  v_payment public.payments%rowtype;
  v_updated public.payments%rowtype;
  v_updated_rows jsonb := '[]'::jsonb;
  v_updated_count integer := 0;
  v_status text;
  v_reason text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select * into v_batch
  from public.payment_batches
  where id = p_batch_id
  for update;

  if not found then
    raise exception 'Payment batch not found';
  end if;

  if not public.can_view_payments_for_club(v_batch.club_id) then
    raise exception 'Only the chair or treasurer can run payment matching';
  end if;

  if p_results is null or jsonb_typeof(p_results) <> 'array' then
    raise exception 'Match results must be an array';
  end if;

  perform set_config('app.payment_write', 'on', true);
  perform set_config('app.payment_match', 'on', true);

  for v_item in
    select elem from jsonb_array_elements(p_results) as x(elem)
  loop
    v_status := trim(coalesce(v_item ->> 'status', ''));
    v_reason := trim(coalesce(v_item ->> 'reason', ''));

    if v_status not in ('verified', 'not_found', 'amount_mismatch', 'duplicate', 'needs_review') then
      raise exception 'Invalid payment status';
    end if;

    if char_length(v_reason) > 1000 then
      raise exception 'Payment reason must be 1000 characters or fewer';
    end if;

    select * into v_payment
    from public.payments
    where id = (v_item ->> 'id')::uuid
      and batch_id = p_batch_id
      and club_id = v_batch.club_id;

    if not found then
      raise exception 'Payment not found in this batch';
    end if;

    -- Automatic matching can never mark a payment verified without a bank
    -- statement row for the same event having the same UTR and exact amount.
    if v_status = 'verified'
       and not exists (
         select 1
         from public.statement_rows s
         where s.club_id = v_batch.club_id
           and s.event_id = v_batch.event_id
           and upper(regexp_replace(s.utr, '[[:space:]]+', '', 'g'))
             = upper(regexp_replace(v_payment.utr, '[[:space:]]+', '', 'g'))
           and s.amount = v_payment.amount
       )
    then
      raise exception 'Verified payments need a matching UTR and exact amount in the bank statement';
    end if;

    -- Manual reviews are preserved if matching is run again.
    if v_payment.reviewed_by is not null then
      continue;
    end if;

    update public.payments
    set status = v_status,
        reason = v_reason
    where id = v_payment.id
      and batch_id = p_batch_id
      and club_id = v_batch.club_id
      and reviewed_by is null
    returning * into v_updated;

    if found then
      v_updated_count := v_updated_count + 1;
      v_updated_rows := v_updated_rows || jsonb_build_array(to_jsonb(v_updated));
    end if;
  end loop;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'updated_count', v_updated_count,
    'payments', v_updated_rows
  );
end;
$$;

create or replace function public.review_payment(
  p_payment_id uuid,
  p_status text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_payment public.payments%rowtype;
  v_batch public.payment_batches%rowtype;
  v_updated public.payments%rowtype;
  v_status text := trim(coalesce(p_status, ''));
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found';
  end if;

  if not public.can_view_payments_for_club(v_payment.club_id) then
    raise exception 'Only the chair or treasurer can review payments';
  end if;

  if v_status not in ('verified', 'not_found', 'amount_mismatch', 'duplicate', 'needs_review') then
    raise exception 'Invalid payment status';
  end if;

  if char_length(v_reason) < 1 or char_length(v_reason) > 1000 then
    raise exception 'A manual review reason is required (up to 1000 characters)';
  end if;

  select * into v_batch
  from public.payment_batches
  where id = v_payment.batch_id;

  if v_batch.uploaded_by is not null and v_batch.uploaded_by = v_actor then
    raise exception 'Nobody can review their own payment claim (you uploaded this batch)';
  end if;

  perform set_config('app.payment_write', 'on', true);
  perform set_config('app.payment_review', 'on', true);

  update public.payments
  set status = v_status,
      reason = v_reason,
      reviewed_by = v_actor,
      reviewed_at = now(),
      updated_at = now()
  where id = p_payment_id
  returning * into v_updated;

  insert into public.activity_log (club_id, actor_id, action, target, metadata)
  values (
    v_payment.club_id,
    v_actor,
    'payment_reviewed',
    v_payment.name,
    jsonb_build_object(
      'payment_id', v_payment.id,
      'batch_id', v_payment.batch_id,
      'utr', v_payment.utr,
      'from_status', v_payment.status,
      'to_status', v_status,
      'reason', v_reason
    )
  );

  return to_jsonb(v_updated);
end;
$$;

revoke all on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) from public;
revoke all on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) from anon;
grant execute on function public.create_payment_batch(uuid, text, text, jsonb, jsonb) to authenticated;

revoke all on function public.apply_payment_match(uuid, jsonb) from public;
revoke all on function public.apply_payment_match(uuid, jsonb) from anon;
grant execute on function public.apply_payment_match(uuid, jsonb) to authenticated;

revoke all on function public.review_payment(uuid, text, text) from public;
revoke all on function public.review_payment(uuid, text, text) from anon;
grant execute on function public.review_payment(uuid, text, text) to authenticated;
