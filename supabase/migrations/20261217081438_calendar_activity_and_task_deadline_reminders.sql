-- Calendar reminders are derived from canonical task records. The calendar
-- page reads business records under the signed-in user's existing RLS scope;
-- this private queue only makes task deadline alerts reliable and idempotent.
begin;

create table if not exists public.task_deadline_reminder_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  due_on date not null,
  scheduled_for timestamptz not null,
  delivery_status text not null default 'PENDING'
    check (delivery_status in ('PENDING', 'SENT', 'CANCELLED')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, recipient_id, due_on)
);

create index if not exists task_deadline_reminder_pending_idx
  on public.task_deadline_reminder_events (scheduled_for, id)
  where delivery_status = 'PENDING';
create index if not exists task_deadline_reminder_task_idx
  on public.task_deadline_reminder_events (task_id, delivery_status);

alter table public.task_deadline_reminder_events enable row level security;
revoke all on public.task_deadline_reminder_events from public, anon, authenticated;

create or replace function private.sync_task_deadline_reminders(target_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_row public.tasks%rowtype;
  workspace_timezone text;
  deadline_at timestamptz;
  reminder_at timestamptz;
begin
  update public.task_deadline_reminder_events
  set delivery_status = 'CANCELLED', updated_at = now()
  where task_id = target_task_id and delivery_status = 'PENDING';

  select * into task_row from public.tasks where id = target_task_id;
  if task_row.id is null or task_row.due_on is null
     or task_row.status in ('completed', 'cancelled') then
    return;
  end if;

  select coalesce(workspace.timezone, 'Africa/Addis_Ababa')
    into workspace_timezone
  from public.workspaces workspace
  where workspace.id = task_row.workspace_id;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = workspace_timezone) then
    workspace_timezone := 'Africa/Addis_Ababa';
  end if;

  deadline_at := task_row.due_on::timestamp at time zone workspace_timezone;
  if deadline_at <= now() then return; end if;
  reminder_at := greatest(now(), deadline_at - interval '24 hours');

  insert into public.task_deadline_reminder_events
    (workspace_id, task_id, recipient_id, due_on, scheduled_for)
  select task_row.workspace_id, task_row.id, profile.id, task_row.due_on, reminder_at
  from public.task_assignees assignment
  join public.employees employee on employee.id = assignment.employee_id
  join public.profiles profile on profile.id = employee.profile_id
  where assignment.task_id = task_row.id
    and employee.workspace_id = task_row.workspace_id
    and employee.employment_status = 'active'
    and profile.is_active
    and profile.account_type = 'staff'
  on conflict (task_id, recipient_id, due_on) do update
    set scheduled_for = excluded.scheduled_for,
        delivery_status = case
          when public.task_deadline_reminder_events.delivery_status = 'SENT' then 'SENT'
          else 'PENDING'
        end,
        updated_at = now();
end;
$$;
revoke all on function private.sync_task_deadline_reminders(uuid) from public, anon, authenticated;

create or replace function private.sync_task_deadline_reminders_from_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.sync_task_deadline_reminders(new.id);
  return new;
end;
$$;
revoke all on function private.sync_task_deadline_reminders_from_task() from public, anon, authenticated;
drop trigger if exists task_deadline_reminders_sync on public.tasks;
create trigger task_deadline_reminders_sync
  after insert or update of due_on, status on public.tasks
  for each row execute function private.sync_task_deadline_reminders_from_task();

create or replace function private.sync_task_deadline_reminders_from_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.sync_task_deadline_reminders(old.task_id);
    return old;
  end if;
  perform private.sync_task_deadline_reminders(new.task_id);
  if tg_op = 'UPDATE' and old.task_id is distinct from new.task_id then
    perform private.sync_task_deadline_reminders(old.task_id);
  end if;
  return new;
end;
$$;
revoke all on function private.sync_task_deadline_reminders_from_assignee() from public, anon, authenticated;
drop trigger if exists task_assignee_deadline_reminders_sync on public.task_assignees;
create trigger task_assignee_deadline_reminders_sync
  after insert or update or delete on public.task_assignees
  for each row execute function private.sync_task_deadline_reminders_from_assignee();

create or replace function public.process_task_deadline_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  reminder record;
  task_row public.tasks%rowtype;
  workspace_timezone text;
  inserted_count integer := 0;
begin
  for reminder in
    select event.id, event.task_id, event.recipient_id, event.due_on
    from public.task_deadline_reminder_events event
    where event.delivery_status = 'PENDING' and event.scheduled_for <= now()
    order by event.scheduled_for, event.id
    for update skip locked
    limit 100
  loop
    select * into task_row from public.tasks where id = reminder.task_id;
    select coalesce(workspace.timezone, 'Africa/Addis_Ababa')
      into workspace_timezone
    from public.workspaces workspace
    where workspace.id = task_row.workspace_id;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = workspace_timezone) then
      workspace_timezone := 'Africa/Addis_Ababa';
    end if;
    if task_row.id is null
       or task_row.due_on is distinct from reminder.due_on
       or task_row.status in ('completed', 'cancelled')
       or task_row.due_on::timestamp at time zone workspace_timezone <= now()
       or not exists (
         select 1 from public.task_assignees assignment
         join public.employees employee on employee.id = assignment.employee_id
         where assignment.task_id = task_row.id and employee.profile_id = reminder.recipient_id
       )
       or not exists (
         select 1 from public.profiles profile
         where profile.id = reminder.recipient_id and profile.is_active and profile.account_type = 'staff'
       ) then
      update public.task_deadline_reminder_events
      set delivery_status = 'CANCELLED', updated_at = now()
      where id = reminder.id and delivery_status = 'PENDING';
      continue;
    end if;

    insert into public.notifications (recipient_id, type, title, body, entity_type, entity_id)
    values (
      reminder.recipient_id,
      'TASK_DUE',
      'Task deadline approaching',
      format('%s is due on %s. Open the task to review progress and next steps.', task_row.title, to_char(task_row.due_on, 'DD Mon YYYY')),
      'task', task_row.id
    );
    update public.task_deadline_reminder_events
    set delivery_status = 'SENT', notified_at = now(), updated_at = now()
    where id = reminder.id and delivery_status = 'PENDING';
    inserted_count := inserted_count + 1;
  end loop;
  return inserted_count;
end;
$$;
revoke all on function public.process_task_deadline_reminders() from public, anon, authenticated;
grant execute on function public.process_task_deadline_reminders() to service_role;

-- Backfill future deadlines and keep reminders refreshed as assignments or
-- due dates change. The unique key prevents repeated alerts for one deadline.
do $$
declare task_id_value uuid;
begin
  for task_id_value in
    select task.id from public.tasks task
    where task.due_on is not null and task.status not in ('completed', 'cancelled')
      and exists (select 1 from public.task_assignees assignment where assignment.task_id = task.id)
  loop
    perform private.sync_task_deadline_reminders(task_id_value);
  end loop;

  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(job.jobid)
    from cron.job job
    where job.jobname = 'betanor-task-deadline-reminders';
    perform cron.schedule(
      'betanor-task-deadline-reminders',
      '* * * * *',
      'select public.process_task_deadline_reminders()'
    );
  end if;
end;
$$;

commit;
