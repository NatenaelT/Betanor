-- Add decision history, reversible archival, and durable 48-hour deadline
-- notifications to the existing tender registration and workflow tables.

alter table public.tenders
  add column if not exists decision_status text not null default 'PENDING',
  add column if not exists decision_reason text,
  add column if not exists decision_by uuid references public.profiles(id) on delete set null,
  add column if not exists decision_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.profiles(id) on delete set null,
  add column if not exists archive_reason text,
  add column if not exists archived_previous_status text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenders_decision_status_check') then
    alter table public.tenders add constraint tenders_decision_status_check
      check (decision_status in ('PENDING', 'GO', 'NO_GO'));
  end if;
end $$;

-- Existing tenders that have already entered delivery represent a past GO
-- transition. No actor or timestamp is fabricated for that historical data.
update public.tenders
set decision_status = 'GO'
where status in ('IN_PROGRESS', 'READY_FOR_SUBMISSION', 'UNDER_EVALUATION', 'AWARDED', 'LOST')
  and decision_status = 'PENDING';

create table if not exists public.tender_decision_history (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete restrict,
  action text not null check (action in ('GO', 'NO_GO', 'ARCHIVE', 'RESTORE')),
  reason text,
  previous_status text not null,
  new_status text not null,
  previous_archive_state boolean not null default false,
  new_archive_state boolean not null default false,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  acted_at timestamptz not null default now()
);
create index if not exists tender_decision_history_tender_idx
  on public.tender_decision_history(tender_id, acted_at desc);
alter table public.tender_decision_history enable row level security;
revoke all on public.tender_decision_history from anon, authenticated;
grant select on public.tender_decision_history to authenticated;
drop policy if exists tender_decision_history_read on public.tender_decision_history;
create policy tender_decision_history_read on public.tender_decision_history
  for select to authenticated
  using (exists (
    select 1 from public.tenders tender
    where tender.id = tender_decision_history.tender_id
      and (
        (select private.has_permission('tender.view_all', tender.workspace_id))
        or ((select private.has_permission('tender.read', tender.workspace_id))
          and (tender.owner_id = (select auth.uid()) or tender.created_by = (select auth.uid())))
      )
  ));

insert into public.permissions(code, module, description)
values
  ('tender.decide', 'tenders', 'Record GO or NO-GO decisions for registered tenders'),
  ('tender.archive', 'tenders', 'Archive active tenders while preserving their history'),
  ('tender.restore', 'tenders', 'Restore archived tenders for reconsideration')
on conflict (code) do update set module = excluded.module, description = excluded.description;

with seed(role_code, permission_code) as (
  values
    ('SUPER_ADMIN', 'tender.decide'), ('SUPER_ADMIN', 'tender.archive'), ('SUPER_ADMIN', 'tender.restore'),
    ('ADMIN', 'tender.decide'), ('ADMIN', 'tender.archive'), ('ADMIN', 'tender.restore'),
    ('MANAGEMENT', 'tender.decide'), ('MANAGEMENT', 'tender.archive'), ('MANAGEMENT', 'tender.restore')
)
insert into public.role_permissions(role_id, permission_id)
select role.id, permission.id
from seed
join public.roles role on role.code = seed.role_code and role.workspace_id is null
join public.permissions permission on permission.code = seed.permission_code
on conflict do nothing;

-- Decision and archive columns, including the initial transition to the
-- management workflow, can only be changed through the checked RPCs below.
create or replace function private.guard_tender_decision_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('betanor.tender_decision_rpc', true) = 'on' then
    return new;
  end if;

  if old.archived_at is not null
     and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
    raise exception 'Archived tenders are read-only until an authorized manager restores them.'
      using errcode = '42501';
  end if;

  if (new.decision_status, new.decision_reason, new.decision_by, new.decision_at,
      new.archived_at, new.archived_by, new.archive_reason, new.archived_previous_status)
      is distinct from
     (old.decision_status, old.decision_reason, old.decision_by, old.decision_at,
      old.archived_at, old.archived_by, old.archive_reason, old.archived_previous_status)
     or (old.status in ('DRAFT', 'GO_NO_GO') and new.status = 'IN_PROGRESS')
     or (old.decision_status = 'GO' and new.status in ('DRAFT', 'GO_NO_GO')) then
    raise exception 'Tender decisions and archival must use the authorized decision actions.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_tender_decision_fields() from public, anon, authenticated;
drop trigger if exists guard_tender_decision_fields on public.tenders;
create trigger guard_tender_decision_fields before update on public.tenders
for each row execute function private.guard_tender_decision_fields();

create or replace function private.add_tender_requirements_on_go(p_tender public.tenders)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  item_title text;
  item_category text;
  item_mandatory boolean;
  source_requirements jsonb;
begin
  if exists (select 1 from public.tender_requirements requirement where requirement.tender_id = p_tender.id) then
    return;
  end if;

  source_requirements := case
    when jsonb_typeof(p_tender.source_data -> 'requirements') = 'array' then p_tender.source_data -> 'requirements'
    when jsonb_typeof(p_tender.source_data -> 'required_documents') = 'array' then p_tender.source_data -> 'required_documents'
    else '[]'::jsonb
  end;

  for item in select value from jsonb_array_elements(source_requirements)
  loop
    item_title := case when jsonb_typeof(item) = 'string' then item #>> '{}' else coalesce(item ->> 'title', item ->> 'name', item ->> 'requirement') end;
    item_title := left(trim(coalesce(item_title, '')), 240);
    if item_title = '' then continue; end if;
    item_category := left(coalesce(item ->> 'category', 'Other'), 80);
    item_mandatory := case
      when jsonb_typeof(item -> 'is_mandatory') = 'boolean' then (item ->> 'is_mandatory')::boolean
      when jsonb_typeof(item -> 'mandatory') = 'boolean' then (item ->> 'mandatory')::boolean
      else true
    end;
    insert into public.tender_requirements(tender_id, title, description, category, is_mandatory)
    values (p_tender.id, item_title, nullif(left(coalesce(item ->> 'description', ''), 2000), ''), item_category, item_mandatory);
  end loop;

  if not exists (select 1 from public.tender_requirements where tender_id = p_tender.id) then
    insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
    values
      (p_tender.id, 'Technical proposal prepared and reviewed', nullif(left(coalesce(p_tender.description, ''), 2000), ''), 'Technical', true, 10),
      (p_tender.id, 'Financial proposal and costing prepared', nullif(left(coalesce(p_tender.payment_terms, ''), 2000), ''), 'Financial', true, 20);

    if nullif(trim(coalesce(p_tender.eligibility_requirements, '')), '') is not null then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Eligibility criteria and credentials verified', left(p_tender.eligibility_requirements, 2000), 'Licences & Registrations', true, 30);
    end if;
    if nullif(trim(coalesce(p_tender.submission_method, p_tender.submission_location, '')), '') is not null then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Submission instructions confirmed', concat_ws(' · ', p_tender.submission_method, p_tender.submission_location), 'Submission', true, 40);
    end if;
    if p_tender.bid_security_required is true then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'CPO / bid security prepared', case when p_tender.bid_security_amount is not null then format('%s %s', p_tender.currency_code, p_tender.bid_security_amount) end, 'Security & Guarantees', true, 50);
    end if;
    if p_tender.performance_security_required is true then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Performance security requirement reviewed', null, 'Security & Guarantees', true, 60);
    end if;
  end if;
end;
$$;
revoke all on function private.add_tender_requirements_on_go(public.tenders) from public, anon, authenticated;

create or replace function public.record_tender_decision(
  tender_id_input uuid,
  decision_input text,
  reason_input text default null
)
returns public.tenders
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  actor_label text;
  tender_row public.tenders%rowtype;
  next_decision text := upper(trim(coalesce(decision_input, '')));
  reason text := nullif(trim(coalesce(reason_input, '')), '');
  previous_status text;
begin
  if actor is null then raise exception 'Sign in to record a tender decision.' using errcode = '42501'; end if;
  if next_decision not in ('GO', 'NO_GO') then raise exception 'Choose GO or NO-GO.' using errcode = '22023'; end if;
  if next_decision = 'NO_GO' and (reason is null or length(reason) > 2000) then
    raise exception 'Enter a reason for the NO-GO decision (up to 2,000 characters).' using errcode = '22023';
  end if;
  if next_decision = 'GO' and length(coalesce(reason, '')) > 2000 then
    raise exception 'Decision reason must be 2,000 characters or fewer.' using errcode = '22023';
  end if;

  select * into tender_row from public.tenders where id = tender_id_input for update;
  if tender_row.id is null then raise exception 'Tender not found.' using errcode = 'P0002'; end if;
  if not private.has_permission('tender.decide', tender_row.workspace_id)
     or not private.has_permission('tender.read', tender_row.workspace_id) then
    raise exception 'Tender decision permission is required.' using errcode = '42501';
  end if;
  if tender_row.archived_at is not null or tender_row.status not in ('DRAFT', 'GO_NO_GO')
     or tender_row.decision_status <> 'PENDING' then
    raise exception 'This tender is no longer awaiting a GO/NO-GO decision.' using errcode = '55000';
  end if;
  previous_status := tender_row.status;
  select coalesce(nullif(trim(profile.full_name), ''), profile.email_address, 'Betanor user')
    into actor_label from public.profiles profile where profile.id = actor;
  actor_label := coalesce(actor_label, 'Betanor user');

  perform set_config('betanor.tender_decision_rpc', 'on', true);
  if next_decision = 'GO' then
    update public.tenders
    set status = 'IN_PROGRESS', decision_status = 'GO', decision_reason = reason,
        decision_by = actor, decision_at = now(), archived_at = null, archived_by = null,
        archive_reason = null, archived_previous_status = null, updated_at = now()
    where id = tender_row.id returning * into tender_row;
    perform private.add_tender_requirements_on_go(tender_row);
  else
    update public.tenders
    set decision_status = 'NO_GO', decision_reason = reason, decision_by = actor,
        decision_at = now(), archived_at = now(), archived_by = actor,
        archive_reason = reason, archived_previous_status = status, updated_at = now()
    where id = tender_row.id returning * into tender_row;
  end if;
  insert into public.tender_decision_history(tender_id, action, reason, previous_status, new_status,
    previous_archive_state, new_archive_state, actor_id, actor_name)
  values (tender_row.id, next_decision, reason, previous_status, tender_row.status,
    false, tender_row.archived_at is not null, actor, actor_label);
  insert into public.tender_activities(tender_id, activity_type, body, actor_id, metadata)
  values (tender_row.id, 'DECISION_' || next_decision,
    case when next_decision = 'GO' then 'Tender approved GO and moved into tender management.' else 'Tender marked NO-GO and archived.' end,
    actor, jsonb_build_object('reason', reason, 'decision_at', tender_row.decision_at));
  return tender_row;
end;
$$;
revoke all on function public.record_tender_decision(uuid, text, text) from public, anon;
grant execute on function public.record_tender_decision(uuid, text, text) to authenticated;

create or replace function public.archive_tender(tender_id_input uuid, reason_input text)
returns public.tenders language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  actor_label text;
  tender_row public.tenders%rowtype;
  reason text := nullif(trim(coalesce(reason_input, '')), '');
  previous_status text;
begin
  if actor is null then raise exception 'Sign in to archive this tender.' using errcode = '42501'; end if;
  if reason is null or length(reason) > 2000 then raise exception 'Enter an archive reason (up to 2,000 characters).' using errcode = '22023'; end if;
  select * into tender_row from public.tenders where id = tender_id_input for update;
  if tender_row.id is null then raise exception 'Tender not found.' using errcode = 'P0002'; end if;
  if not private.has_permission('tender.archive', tender_row.workspace_id)
     or not private.has_permission('tender.read', tender_row.workspace_id) then raise exception 'Tender archive permission is required.' using errcode = '42501'; end if;
  if tender_row.archived_at is not null or tender_row.status in ('SUBMITTED', 'UNDER_EVALUATION', 'AWARDED', 'LOST', 'CANCELLED') then
    raise exception 'This tender cannot be archived in its current state.' using errcode = '55000';
  end if;
  previous_status := tender_row.status;
  select coalesce(nullif(trim(profile.full_name), ''), profile.email_address, 'Betanor user') into actor_label
    from public.profiles profile where profile.id = actor;
  perform set_config('betanor.tender_decision_rpc', 'on', true);
  update public.tenders set archived_at = now(), archived_by = actor, archive_reason = reason,
    archived_previous_status = status, updated_at = now() where id = tender_row.id returning * into tender_row;
  insert into public.tender_decision_history(tender_id, action, reason, previous_status, new_status,
    previous_archive_state, new_archive_state, actor_id, actor_name)
  values (tender_row.id, 'ARCHIVE', reason, previous_status, tender_row.status, false, true, actor, coalesce(actor_label, 'Betanor user'));
  insert into public.tender_activities(tender_id, activity_type, body, actor_id, metadata)
  values (tender_row.id, 'ARCHIVED', 'Tender archived.', actor, jsonb_build_object('reason', reason));
  return tender_row;
end;
$$;
revoke all on function public.archive_tender(uuid, text) from public, anon;
grant execute on function public.archive_tender(uuid, text) to authenticated;

create or replace function public.restore_tender(tender_id_input uuid, reason_input text default null)
returns public.tenders language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  actor_label text;
  tender_row public.tenders%rowtype;
  previous_status text;
  restored_status text;
  reason text := nullif(trim(coalesce(reason_input, '')), '');
begin
  if actor is null then raise exception 'Sign in to restore this tender.' using errcode = '42501'; end if;
  if length(coalesce(reason, '')) > 2000 then raise exception 'Restore note must be 2,000 characters or fewer.' using errcode = '22023'; end if;
  select * into tender_row from public.tenders where id = tender_id_input for update;
  if tender_row.id is null then raise exception 'Tender not found.' using errcode = 'P0002'; end if;
  if not private.has_permission('tender.restore', tender_row.workspace_id)
     or not private.has_permission('tender.read', tender_row.workspace_id) then raise exception 'Tender restore permission is required.' using errcode = '42501'; end if;
  if tender_row.archived_at is null then raise exception 'This tender is not archived.' using errcode = '55000'; end if;
  previous_status := tender_row.status;
  restored_status := coalesce(tender_row.archived_previous_status, 'GO_NO_GO');
  if tender_row.decision_status = 'NO_GO' then
    restored_status := case when restored_status in ('DRAFT', 'GO_NO_GO') then restored_status else 'GO_NO_GO' end;
  end if;
  select coalesce(nullif(trim(profile.full_name), ''), profile.email_address, 'Betanor user') into actor_label
    from public.profiles profile where profile.id = actor;
  perform set_config('betanor.tender_decision_rpc', 'on', true);
  update public.tenders set status = restored_status, decision_status = case when decision_status = 'NO_GO' then 'PENDING' else decision_status end,
    decision_reason = case when decision_status = 'NO_GO' then null else decision_reason end,
    decision_by = case when decision_status = 'NO_GO' then null else decision_by end,
    decision_at = case when decision_status = 'NO_GO' then null else decision_at end,
    archived_at = null, archived_by = null, archive_reason = null, archived_previous_status = null,
    updated_at = now()
  where id = tender_row.id returning * into tender_row;
  insert into public.tender_decision_history(tender_id, action, reason, previous_status, new_status,
    previous_archive_state, new_archive_state, actor_id, actor_name)
  values (tender_row.id, 'RESTORE', reason, previous_status, tender_row.status, true, false, actor, coalesce(actor_label, 'Betanor user'));
  insert into public.tender_activities(tender_id, activity_type, body, actor_id, metadata)
  values (tender_row.id, 'RESTORED', 'Tender restored for reconsideration.', actor, jsonb_build_object('reason', reason));
  return tender_row;
end;
$$;
revoke all on function public.restore_tender(uuid, text) from public, anon;
grant execute on function public.restore_tender(uuid, text) to authenticated;

-- Registered NO-GO tenders and manual archives are retained and cannot be
-- permanently deleted, including after restoration.
drop policy if exists tender_delete on public.tenders;
create policy tender_delete on public.tenders for delete to authenticated
  using ((select private.has_permission('tender.delete', workspace_id)) and status = 'DRAFT' and archived_at is null);

create or replace function private.prevent_tender_delete_with_checklist_files()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'DRAFT' or old.archived_at is not null
     or exists (select 1 from public.tender_decision_history history where history.tender_id = old.id) then
    raise exception 'Only undecided active draft tenders can be permanently deleted. Archive other tenders to preserve their history.'
      using errcode = '55000';
  end if;
  if exists (select 1 from public.tender_requirements requirement where requirement.tender_id = old.id and requirement.attachment_path is not null) then
    raise exception 'Remove tender checklist attachments before deleting this tender.' using errcode = '23503';
  end if;
  return old;
end;
$$;
revoke all on function private.prevent_tender_delete_with_checklist_files() from public, anon, authenticated;

-- The same durable reminder table serves guarantee reminders and 48-hour
-- tender deadlines. One event is unique per tender and exact deadline value.
alter table public.tender_reminder_events
  add column if not exists deadline_at timestamptz,
  add column if not exists scheduled_for timestamptz,
  add column if not exists delivery_status text;
update public.tender_reminder_events set delivery_status = case when notified_at is not null then 'SENT' else 'PENDING' end where delivery_status is null;
alter table public.tender_reminder_events alter column delivery_status set default 'PENDING';
alter table public.tender_reminder_events alter column delivery_status set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tender_reminder_events_delivery_status_check') then
    alter table public.tender_reminder_events add constraint tender_reminder_events_delivery_status_check
      check (delivery_status in ('PENDING', 'SENT', 'CANCELLED'));
  end if;
end $$;
create unique index if not exists tender_deadline_reminder_unique_idx
  on public.tender_reminder_events(tender_id, reminder_kind, deadline_at)
  where reminder_kind = 'TENDER_DEADLINE';
create index if not exists tender_deadline_reminder_due_idx
  on public.tender_reminder_events(scheduled_for, created_at)
  where reminder_kind = 'TENDER_DEADLINE' and delivery_status = 'PENDING';

create or replace function private.sync_tender_deadline_reminder()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  deadline timestamptz := new.submission_deadline;
  is_active boolean;
  notify_at timestamptz;
  reminder_days integer;
begin
  is_active := new.archived_at is null
    and new.decision_status <> 'NO_GO'
    and new.status not in ('DRAFT', 'SUBMITTED', 'UNDER_EVALUATION', 'AWARDED', 'LOST', 'CANCELLED')
    and deadline is not null and deadline > now();

  update public.tender_reminder_events
    set delivery_status = 'CANCELLED'
    where tender_id = new.id and reminder_kind = 'TENDER_DEADLINE'
      and delivery_status = 'PENDING'
      and (not is_active or deadline_at is distinct from deadline);

  if not is_active then return new; end if;
  notify_at := deadline - interval '48 hours';
  if notify_at <= now() then
    notify_at := now();
    reminder_days := 0;
  else
    reminder_days := 2;
  end if;

  insert into public.tender_reminder_events(tender_id, reminder_kind, reminder_date, days_before,
    deadline_at, scheduled_for, delivery_status)
  values (new.id, 'TENDER_DEADLINE', deadline::date, reminder_days, deadline, notify_at, 'PENDING')
  on conflict (tender_id, reminder_kind, deadline_at) where reminder_kind = 'TENDER_DEADLINE'
  do update set reminder_date = excluded.reminder_date, days_before = excluded.days_before,
    scheduled_for = excluded.scheduled_for,
    delivery_status = case when public.tender_reminder_events.delivery_status = 'SENT' then 'SENT' else 'PENDING' end;
  return new;
end;
$$;
revoke all on function private.sync_tender_deadline_reminder() from public, anon, authenticated;
drop trigger if exists sync_tender_deadline_reminder on public.tenders;
create trigger sync_tender_deadline_reminder after insert or update of submission_deadline, status, decision_status, archived_at
  on public.tenders for each row execute function private.sync_tender_deadline_reminder();

create or replace function private.tender_notification_recipients(tender_input uuid, event_input text)
returns table(profile_id uuid)
language sql stable security definer set search_path = '' as $$
  select profile.id
  from public.tenders tender
  join public.profiles profile on (profile.workspace_id is null or profile.workspace_id = tender.workspace_id)
    and profile.account_type = 'staff' and profile.is_active
  where tender.id = tender_input
    and private.telegram_user_has_permission(profile.id, 'tender.read', tender.workspace_id)
    and (profile.id = tender.owner_id or profile.id = tender.created_by
      or private.telegram_user_has_permission(profile.id, 'tender.view_all', tender.workspace_id))
    and (upper(event_input) <> 'TENDER_DECISION_REQUIRED'
      or profile.id = tender.owner_id or profile.id = tender.created_by
      or private.telegram_user_has_permission(profile.id, 'tender.decide', tender.workspace_id))
$$;
revoke all on function private.tender_notification_recipients(uuid, text) from public, anon, authenticated;

create or replace function private.tender_notification_body(p_tender public.tenders, p_status_label text, p_remaining text)
returns text language sql stable set search_path = '' as $$
  select concat_ws(chr(10),
    format('Tender: %s', p_tender.title),
    format('Organization: %s', coalesce(nullif(p_tender.procuring_organization, ''), 'Not recorded')),
    format('Reference: %s', p_tender.reference_number),
    format('Submission deadline: %s', case when p_tender.submission_deadline is null then 'Not set'
      else to_char(p_tender.submission_deadline at time zone 'Africa/Addis_Ababa', 'DD Mon YYYY HH24:MI') || ' EAT' end),
    format('Time remaining: %s', p_remaining),
    format('Status: %s', p_status_label),
    format('Open: /workspace/tenders/%s', p_tender.id))
$$;
revoke all on function private.tender_notification_body(public.tenders, text, text) from public, anon, authenticated;

create or replace function private.notify_tender_registration_and_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  event_name text;
  event_title text;
  remaining text;
begin
  if (tg_op = 'INSERT' and new.status = 'GO_NO_GO')
     or (tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'GO_NO_GO' and new.decision_status = 'PENDING') then
    event_name := 'TENDER_REGISTERED';
    event_title := 'New tender registered';
    remaining := case when new.submission_deadline is null then 'Not set'
      when new.submission_deadline <= now() then 'Expired'
      else concat(floor(extract(epoch from (new.submission_deadline - now())) / 86400)::int, ' days ', floor(mod(extract(epoch from (new.submission_deadline - now()))::numeric, 86400) / 3600)::int, ' hours ', floor(mod(extract(epoch from (new.submission_deadline - now()))::numeric, 3600) / 60)::int, ' minutes') end;
    for recipient in select profile_id from private.tender_notification_recipients(new.id, event_name) loop
      insert into public.notifications(recipient_id, type, title, body, entity_type, entity_id)
      values (recipient, event_name, event_title, private.tender_notification_body(new, 'Pending GO/NO-GO', remaining), 'tender', new.id);
    end loop;
    event_name := 'TENDER_DECISION_REQUIRED';
    event_title := 'Tender requires a GO/NO-GO decision';
    for recipient in select profile_id from private.tender_notification_recipients(new.id, event_name) loop
      insert into public.notifications(recipient_id, type, title, body, entity_type, entity_id)
      values (recipient, event_name, event_title, private.tender_notification_body(new, 'Pending GO/NO-GO', remaining), 'tender', new.id);
    end loop;
  elsif tg_op = 'UPDATE' and old.decision_status is distinct from new.decision_status and new.decision_status = 'GO' then
    event_name := 'TENDER_GO_APPROVED';
    event_title := 'Tender approved as GO';
    remaining := case when new.submission_deadline is null then 'Not set'
      when new.submission_deadline <= now() then 'Expired'
      else concat(floor(extract(epoch from (new.submission_deadline - now())) / 86400)::int, ' days ', floor(mod(extract(epoch from (new.submission_deadline - now()))::numeric, 86400) / 3600)::int, ' hours ', floor(mod(extract(epoch from (new.submission_deadline - now()))::numeric, 3600) / 60)::int, ' minutes') end;
    for recipient in select profile_id from private.tender_notification_recipients(new.id, event_name) loop
      insert into public.notifications(recipient_id, type, title, body, entity_type, entity_id)
      values (recipient, event_name, event_title, private.tender_notification_body(new, 'GO · In progress', remaining), 'tender', new.id);
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_tender_registration_and_decision() from public, anon, authenticated;
drop trigger if exists tender_registration_and_decision_notifications on public.tenders;
create trigger tender_registration_and_decision_notifications after insert or update of decision_status, status
  on public.tenders for each row execute function private.notify_tender_registration_and_decision();

create or replace function public.process_tender_deadline_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  reminder record;
  tender_row public.tenders%rowtype;
  recipient uuid;
  remaining_seconds bigint;
  remaining text;
  inserted_count integer := 0;
begin
  for reminder in
    select event.id, event.tender_id, event.deadline_at, event.days_before
    from public.tender_reminder_events event
    where event.reminder_kind = 'TENDER_DEADLINE'
      and event.delivery_status = 'PENDING'
      and event.scheduled_for <= now()
    order by event.scheduled_for
    for update skip locked
    limit 100
  loop
    select * into tender_row from public.tenders where id = reminder.tender_id;
    if tender_row.id is null or tender_row.archived_at is not null or tender_row.decision_status = 'NO_GO'
       or tender_row.status in ('DRAFT', 'SUBMITTED', 'UNDER_EVALUATION', 'AWARDED', 'LOST', 'CANCELLED')
       or tender_row.submission_deadline is distinct from reminder.deadline_at
       or tender_row.submission_deadline <= now() then
      update public.tender_reminder_events set delivery_status = 'CANCELLED'
        where id = reminder.id and delivery_status = 'PENDING';
      continue;
    end if;

    remaining_seconds := greatest(0, floor(extract(epoch from (tender_row.submission_deadline - now())))::bigint);
    remaining := case when reminder.days_before = 2 then '48 hours'
      else concat(remaining_seconds / 86400, ' days ', mod(remaining_seconds, 86400) / 3600,
        ' hours ', mod(remaining_seconds, 3600) / 60, ' minutes') end;
    for recipient in select profile_id from private.tender_notification_recipients(tender_row.id, 'TENDER_DEADLINE_REMINDER') loop
      insert into public.notifications(recipient_id, type, title, body, entity_type, entity_id)
      values (recipient,
        case when reminder.days_before = 2 then 'TENDER_DEADLINE_REMINDER' else 'TENDER_DEADLINE_WARNING' end,
        case when reminder.days_before = 2 then 'Tender deadline in 48 hours' else 'Tender deadline approaching' end,
        private.tender_notification_body(tender_row, tender_row.status, remaining), 'tender', tender_row.id);
      inserted_count := inserted_count + 1;
    end loop;
    update public.tender_reminder_events set delivery_status = 'SENT', notified_at = now()
      where id = reminder.id and delivery_status = 'PENDING';
  end loop;
  return inserted_count;
end;
$$;
revoke all on function public.process_tender_deadline_reminders() from public, anon, authenticated;
grant execute on function public.process_tender_deadline_reminders() to service_role;

-- Tender messages are safe to include because recipient selection is already
-- restricted to active staff with permission to view the tender. Other events
-- keep the existing privacy-first generic Telegram payload.
create or replace function private.telegram_enqueue_application_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient_workspace_id uuid;
begin
  if left(upper(new.type), 8) = 'SUPPORT_' or left(upper(new.type), 5) = 'CHAT_' then return new; end if;
  select coalesce(profile.workspace_id, tender.workspace_id) into recipient_workspace_id
    from public.profiles profile
    left join public.tenders tender on new.entity_type = 'tender' and tender.id = new.entity_id
    join public.support_notification_preferences preference on preference.profile_id = profile.id and preference.telegram
    join public.telegram_connections connection on connection.profile_id = profile.id
    where profile.id = new.recipient_id and profile.is_active
      and private.notification_event_allowed(profile.id, new.type, 'telegram');
  if recipient_workspace_id is null then return new; end if;

  insert into public.support_notification_outbox(workspace_id, profile_id, event_type, channel, payload)
  values (recipient_workspace_id, new.recipient_id, new.type, 'telegram',
    jsonb_build_object('notification_id', new.id, 'entity_type', new.entity_type, 'entity_id', new.entity_id)
      || case when left(upper(new.type), 7) = 'TENDER_' then jsonb_build_object('notification_title', new.title, 'notification_body', new.body) else '{}'::jsonb end);
  return new;
end;
$$;
revoke all on function private.telegram_enqueue_application_notification() from public, anon, authenticated;

-- If users mute in-app but keep Telegram enabled, retain the same tender-only
-- details in the independent Telegram delivery path.
create or replace function private.filter_notification_by_user_preference()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient_workspace_id uuid;
begin
  if private.notification_event_allowed(new.recipient_id, new.type, 'in_app') then return new; end if;
  if left(upper(new.type), 8) <> 'SUPPORT_' and left(upper(new.type), 5) <> 'CHAT_'
     and exists (select 1 from public.support_notification_preferences preference
       join public.telegram_connections connection on connection.profile_id = preference.profile_id
       where preference.profile_id = new.recipient_id and preference.telegram)
     and private.notification_event_allowed(new.recipient_id, new.type, 'telegram') then
    select coalesce(profile.workspace_id, tender.workspace_id) into recipient_workspace_id from public.profiles profile
      left join public.tenders tender on new.entity_type = 'tender' and tender.id = new.entity_id
      where profile.id = new.recipient_id and profile.is_active;
    if recipient_workspace_id is not null then
      insert into public.support_notification_outbox(workspace_id, profile_id, event_type, channel, payload)
      values (recipient_workspace_id, new.recipient_id, new.type, 'telegram',
        jsonb_build_object('entity_type', new.entity_type, 'entity_id', new.entity_id)
        || case when left(upper(new.type), 7) = 'TENDER_' then jsonb_build_object('notification_title', new.title, 'notification_body', new.body) else '{}'::jsonb end);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.filter_notification_by_user_preference() from public, anon, authenticated;

-- Recheck tender authorization when queued Telegram events are claimed. A role
-- change between enqueue and dispatch must not deliver the former user's link.
create or replace function public.telegram_claim_notifications(batch_limit integer default 20)
returns table(outbox_id uuid, recipient_profile_id uuid, event_type text, payload jsonb, telegram_chat_id text)
language plpgsql security definer set search_path = '' as $$
begin
  update public.support_notification_outbox item
  set status = 'skipped', claimed_at = null,
      last_error = 'Telegram is not linked, the recipient disabled Telegram alerts, or access was removed.'
  where item.channel = 'telegram' and item.status = 'queued'
    and (
      not exists (select 1 from public.telegram_connections connection
        join public.support_notification_preferences preference on preference.profile_id = connection.profile_id and preference.telegram
        join public.profiles profile on profile.id = connection.profile_id and profile.is_active
        where connection.profile_id = item.profile_id)
      or (left(upper(item.event_type), 7) = 'TENDER_' and not exists (
        select 1 from public.tenders tender
        join public.profiles profile on profile.id = item.profile_id and profile.is_active and profile.account_type = 'staff'
        where tender.id::text = item.payload ->> 'entity_id'
          and tender.workspace_id = item.workspace_id
          and private.telegram_user_has_permission(profile.id, 'tender.read', tender.workspace_id)
          and (profile.id = tender.owner_id or profile.id = tender.created_by
            or private.telegram_user_has_permission(profile.id, 'tender.view_all', tender.workspace_id))
          and tender.archived_at is null
          and tender.decision_status <> 'NO_GO'
      ))
    );

  update public.support_notification_outbox item
  set status = 'queued', claimed_at = null, available_at = now()
  where item.channel = 'telegram' and item.status = 'processing' and item.claimed_at < now() - interval '5 minutes';

  return query
  with ready as (
    select item.id, connection.telegram_chat_id
    from public.support_notification_outbox item
    join public.telegram_connections connection on connection.profile_id = item.profile_id
    join public.support_notification_preferences preference on preference.profile_id = item.profile_id and preference.telegram
    join public.profiles profile on profile.id = item.profile_id and profile.is_active
    where item.channel = 'telegram' and item.status = 'queued' and item.available_at <= now()
      and (left(upper(item.event_type), 7) <> 'TENDER_' or exists (
        select 1 from public.tenders tender
        where tender.id::text = item.payload ->> 'entity_id'
          and tender.workspace_id = item.workspace_id
          and private.telegram_user_has_permission(profile.id, 'tender.read', tender.workspace_id)
          and (profile.id = tender.owner_id or profile.id = tender.created_by
            or private.telegram_user_has_permission(profile.id, 'tender.view_all', tender.workspace_id))
          and tender.archived_at is null and tender.decision_status <> 'NO_GO'
      ))
    order by item.created_at
    for update of item skip locked
    limit least(greatest(coalesce(batch_limit, 20), 1), 100)
  )
  update public.support_notification_outbox item
  set status = 'processing', attempts = item.attempts + 1, claimed_at = now(), last_error = null
  from ready
  where item.id = ready.id
  returning item.id, item.profile_id, item.event_type, item.payload, ready.telegram_chat_id;
end;
$$;
revoke all on function public.telegram_claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.telegram_claim_notifications(integer) to service_role;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema extensions';
    execute 'select cron.unschedule(jobid) from cron.job where jobname = ''betanor-tender-deadline-reminders''';
    execute $sql$select cron.schedule('betanor-tender-deadline-reminders', '1 second', 'select public.process_tender_deadline_reminders()')$sql$;
  end if;
exception when others then
  -- The durable scheduler remains usable through the existing service-role
  -- worker if pg_cron is unavailable in a given Supabase environment.
  null;
end;
$do$;
