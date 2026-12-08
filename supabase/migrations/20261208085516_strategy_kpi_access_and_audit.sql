-- Enable the existing strategy and KPI records through permission-scoped RLS.
-- New plans are created as drafts; only reviewers can activate a record.

alter table public.strategies enable row level security;
alter table public.annual_goals enable row level security;
alter table public.department_goals enable row level security;
alter table public.initiatives enable row level security;
alter table public.kpis enable row level security;

grant select on public.strategies, public.annual_goals, public.department_goals, public.initiatives, public.kpis to authenticated;
grant insert (workspace_id, title, description, starts_on, ends_on, status) on public.strategies to authenticated;
grant update (title, description, starts_on, ends_on, status, updated_at) on public.strategies to authenticated;
grant insert (strategy_id, title, description, fiscal_year, owner_id, status) on public.annual_goals to authenticated;
grant update (strategy_id, title, description, fiscal_year, owner_id, status, updated_at) on public.annual_goals to authenticated;
grant insert (annual_goal_id, department_id, title, description, owner_id, status) on public.department_goals to authenticated;
grant update (annual_goal_id, department_id, title, description, owner_id, status, updated_at) on public.department_goals to authenticated;
grant insert (department_goal_id, workspace_id, title, description, owner_id, status, starts_on, ends_on) on public.initiatives to authenticated;
grant update (department_goal_id, title, description, owner_id, status, starts_on, ends_on, updated_at) on public.initiatives to authenticated;
grant insert (workspace_id, department_id, annual_goal_id, department_goal_id, name, description, unit, target_value, current_value, period_start, period_end, owner_id, status) on public.kpis to authenticated;
grant update (department_id, annual_goal_id, department_goal_id, name, description, unit, target_value, current_value, period_start, period_end, owner_id, status, updated_at) on public.kpis to authenticated;

create or replace function private.kpi_department_in_workspace(p_department_id uuid, p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.departments department where department.id = p_department_id and department.workspace_id = p_workspace_id);
$$;

create or replace function private.kpi_employee_in_workspace(p_employee_id uuid, p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees employee where employee.id = p_employee_id and employee.workspace_id = p_workspace_id);
$$;

create or replace function private.kpi_annual_goal_in_workspace(p_goal_id uuid, p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = p_goal_id and strategy.workspace_id = p_workspace_id
  );
$$;

create or replace function private.kpi_department_goal_in_workspace(p_goal_id uuid, p_workspace_id uuid, p_annual_goal_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.department_goals department_goal
    join public.annual_goals annual_goal on annual_goal.id = department_goal.annual_goal_id
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where department_goal.id = p_goal_id
      and strategy.workspace_id = p_workspace_id
      and (p_annual_goal_id is null or department_goal.annual_goal_id = p_annual_goal_id)
  );
$$;

revoke all on function private.kpi_department_in_workspace(uuid, uuid) from public, anon;
revoke all on function private.kpi_employee_in_workspace(uuid, uuid) from public, anon;
revoke all on function private.kpi_annual_goal_in_workspace(uuid, uuid) from public, anon;
revoke all on function private.kpi_department_goal_in_workspace(uuid, uuid, uuid) from public, anon;
grant execute on function private.kpi_department_in_workspace(uuid, uuid) to authenticated;
grant execute on function private.kpi_employee_in_workspace(uuid, uuid) to authenticated;
grant execute on function private.kpi_annual_goal_in_workspace(uuid, uuid) to authenticated;
grant execute on function private.kpi_department_goal_in_workspace(uuid, uuid, uuid) to authenticated;

drop policy if exists "strategy staff read" on public.strategies;
drop policy if exists "strategy configure draft create" on public.strategies;
drop policy if exists "strategy configure draft update" on public.strategies;
drop policy if exists "strategy review update" on public.strategies;
create policy "strategy staff read" on public.strategies for select to authenticated
  using ((select private.has_permission('kpi.read_team', workspace_id)) or (select private.has_permission('kpi.configure', workspace_id)) or (select private.has_permission('kpi.review', workspace_id)));
create policy "strategy configure draft create" on public.strategies for insert to authenticated
  with check ((select private.has_permission('kpi.configure', workspace_id)) and status = 'draft');
create policy "strategy configure draft update" on public.strategies for update to authenticated
  using ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active')
  with check ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active');
create policy "strategy review update" on public.strategies for update to authenticated
  using ((select private.has_permission('kpi.review', workspace_id)))
  with check ((select private.has_permission('kpi.review', workspace_id)));

drop policy if exists "annual goals staff read" on public.annual_goals;
drop policy if exists "annual goals configure draft create" on public.annual_goals;
drop policy if exists "annual goals configure draft update" on public.annual_goals;
drop policy if exists "annual goals review update" on public.annual_goals;
create policy "annual goals staff read" on public.annual_goals for select to authenticated
  using (exists (select 1 from public.strategies strategy where strategy.id = annual_goals.strategy_id));
create policy "annual goals configure draft create" on public.annual_goals for insert to authenticated
  with check (status = 'draft' and exists (
    select 1 from public.strategies strategy
    where strategy.id = annual_goals.strategy_id
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ));
create policy "annual goals configure draft update" on public.annual_goals for update to authenticated
  using (status <> 'active' and exists (
    select 1 from public.strategies strategy
    where strategy.id = annual_goals.strategy_id
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ))
  with check (status <> 'active' and exists (
    select 1 from public.strategies strategy
    where strategy.id = annual_goals.strategy_id
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ));
create policy "annual goals review update" on public.annual_goals for update to authenticated
  using (exists (
    select 1 from public.strategies strategy
    where strategy.id = annual_goals.strategy_id
      and (select private.has_permission('kpi.review', strategy.workspace_id))
  ))
  with check (exists (
    select 1 from public.strategies strategy
    where strategy.id = annual_goals.strategy_id
      and (select private.has_permission('kpi.review', strategy.workspace_id))
  ));

drop policy if exists "department goals staff read" on public.department_goals;
drop policy if exists "department goals configure draft create" on public.department_goals;
drop policy if exists "department goals configure draft update" on public.department_goals;
drop policy if exists "department goals review update" on public.department_goals;
create policy "department goals staff read" on public.department_goals for select to authenticated
  using (exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
  ));
create policy "department goals configure draft create" on public.department_goals for insert to authenticated
  with check (status = 'draft' and exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
      and (select private.kpi_department_in_workspace(department_goals.department_id, strategy.workspace_id))
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ));
create policy "department goals configure draft update" on public.department_goals for update to authenticated
  using (status <> 'active' and exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ))
  with check (status <> 'active' and exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
      and (select private.kpi_department_in_workspace(department_goals.department_id, strategy.workspace_id))
      and (select private.has_permission('kpi.configure', strategy.workspace_id))
  ));
create policy "department goals review update" on public.department_goals for update to authenticated
  using (exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
      and (select private.has_permission('kpi.review', strategy.workspace_id))
  ))
  with check (exists (
    select 1 from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where annual_goal.id = department_goals.annual_goal_id
      and (select private.kpi_department_in_workspace(department_goals.department_id, strategy.workspace_id))
      and (select private.has_permission('kpi.review', strategy.workspace_id))
  ));

drop policy if exists "initiatives staff read" on public.initiatives;
drop policy if exists "initiatives configure draft create" on public.initiatives;
drop policy if exists "initiatives configure draft update" on public.initiatives;
drop policy if exists "initiatives review update" on public.initiatives;
create policy "initiatives staff read" on public.initiatives for select to authenticated
  using ((select private.has_permission('kpi.read_team', workspace_id)) or (select private.has_permission('kpi.configure', workspace_id)) or (select private.has_permission('kpi.review', workspace_id)));
create policy "initiatives configure draft create" on public.initiatives for insert to authenticated
  with check (status = 'draft' and (select private.has_permission('kpi.configure', workspace_id)) and (
    department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id))
  ) and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));
create policy "initiatives configure draft update" on public.initiatives for update to authenticated
  using ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active')
  with check ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active' and (
    department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id))
  ) and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));
create policy "initiatives review update" on public.initiatives for update to authenticated
  using ((select private.has_permission('kpi.review', workspace_id)))
  with check ((select private.has_permission('kpi.review', workspace_id)) and (
    department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id))
  ) and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));

drop policy if exists "kpis read self" on public.kpis;
drop policy if exists "kpis read team" on public.kpis;
drop policy if exists "kpis configure draft create" on public.kpis;
drop policy if exists "kpis configure draft update" on public.kpis;
drop policy if exists "kpis review update" on public.kpis;
create policy "kpis read self" on public.kpis for select to authenticated
  using ((select private.has_permission('kpi.read_self', workspace_id)) and owner_id is not null and (select private.owns_employee(owner_id)));
create policy "kpis read team" on public.kpis for select to authenticated
  using ((select private.has_permission('kpi.read_team', workspace_id)) or (select private.has_permission('kpi.configure', workspace_id)) or (select private.has_permission('kpi.review', workspace_id)));
create policy "kpis configure draft create" on public.kpis for insert to authenticated
  with check (status = 'draft' and (select private.has_permission('kpi.configure', workspace_id))
    and (department_id is null or (select private.kpi_department_in_workspace(department_id, workspace_id)))
    and (annual_goal_id is null or (select private.kpi_annual_goal_in_workspace(annual_goal_id, workspace_id)))
    and (department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id, annual_goal_id)))
    and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));
create policy "kpis configure draft update" on public.kpis for update to authenticated
  using ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active')
  with check ((select private.has_permission('kpi.configure', workspace_id)) and status <> 'active'
    and (department_id is null or (select private.kpi_department_in_workspace(department_id, workspace_id)))
    and (annual_goal_id is null or (select private.kpi_annual_goal_in_workspace(annual_goal_id, workspace_id)))
    and (department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id, annual_goal_id)))
    and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));
create policy "kpis review update" on public.kpis for update to authenticated
  using ((select private.has_permission('kpi.review', workspace_id)))
  with check ((select private.has_permission('kpi.review', workspace_id))
    and (department_id is null or (select private.kpi_department_in_workspace(department_id, workspace_id)))
    and (annual_goal_id is null or (select private.kpi_annual_goal_in_workspace(annual_goal_id, workspace_id)))
    and (department_goal_id is null or (select private.kpi_department_goal_in_workspace(department_goal_id, workspace_id, annual_goal_id)))
    and (owner_id is null or (select private.kpi_employee_in_workspace(owner_id, workspace_id))));

create or replace function public.kpi_directory_options(p_workspace_id uuid)
returns table (option_type text, id uuid, label text, parent_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_workspace_id is null
    or not (private.has_permission('kpi.read_team', p_workspace_id) or private.has_permission('kpi.configure', p_workspace_id) or private.has_permission('kpi.review', p_workspace_id)) then
    raise exception 'Not authorized to read KPI directory options' using errcode = '42501';
  end if;

  return query
    select 'strategy'::text, strategy.id, strategy.title, null::uuid
    from public.strategies strategy
    where strategy.workspace_id = p_workspace_id and strategy.status <> 'archived'
    union all
    select 'annual_goal'::text, annual_goal.id, annual_goal.title, annual_goal.strategy_id
    from public.annual_goals annual_goal
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where strategy.workspace_id = p_workspace_id and annual_goal.status <> 'archived'
    union all
    select 'department_goal'::text, department_goal.id, department_goal.title, department_goal.annual_goal_id
    from public.department_goals department_goal
    join public.annual_goals annual_goal on annual_goal.id = department_goal.annual_goal_id
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where strategy.workspace_id = p_workspace_id and department_goal.status <> 'archived'
    union all
    select 'department'::text, department.id, department.name, null::uuid
    from public.departments department
    where department.workspace_id = p_workspace_id
      and department.status = 'active'
      and (private.has_permission('kpi.read_team', p_workspace_id) or private.has_permission('kpi.configure', p_workspace_id) or private.has_permission('kpi.review', p_workspace_id))
    union all
    select 'employee'::text, employee.id,
      concat_ws(' ', employee.first_name, employee.last_name) || ' · ' || employee.employee_number,
      employee.department_id
    from public.employees employee
    where employee.workspace_id = p_workspace_id
      and employee.employment_status = 'active'
      and (
        private.has_permission('kpi.configure', p_workspace_id)
        or exists (
          select 1 from public.kpis kpi
          where kpi.workspace_id = p_workspace_id and kpi.owner_id = employee.id
        )
      );
end;
$$;
revoke all on function public.kpi_directory_options(uuid) from public, anon;
grant execute on function public.kpi_directory_options(uuid) to authenticated;

create or replace function private.touch_strategy_kpi_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_strategy_kpi_updated_at() from public, anon, authenticated;

create or replace function private.log_strategy_kpi_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_workspace_id uuid;
  new_row jsonb := to_jsonb(new);
begin
  event_workspace_id := nullif(new_row ->> 'workspace_id', '')::uuid;
  if event_workspace_id is null and tg_table_name = 'annual_goals' then
    select strategy.workspace_id into event_workspace_id
    from public.strategies strategy
    where strategy.id = nullif(new_row ->> 'strategy_id', '')::uuid;
  elsif event_workspace_id is null and tg_table_name = 'department_goals' then
    select strategy.workspace_id into event_workspace_id
    from public.department_goals department_goal
    join public.annual_goals annual_goal on annual_goal.id = department_goal.annual_goal_id
    join public.strategies strategy on strategy.id = annual_goal.strategy_id
    where department_goal.id = nullif(new_row ->> 'id', '')::uuid;
  end if;

  insert into public.audit_events (workspace_id, actor_id, entity_type, entity_id, action, payload)
  values (
    event_workspace_id,
    (select auth.uid()),
    tg_table_name,
    nullif(new_row ->> 'id', '')::uuid,
    lower(tg_op),
    jsonb_build_object(
      'reference', coalesce(new_row ->> 'title', new_row ->> 'name', ''),
      'status', coalesce(new_row ->> 'status', ''),
      'owner_id', coalesce(new_row ->> 'owner_id', '')
    )
  );
  return new;
end;
$$;
revoke all on function private.log_strategy_kpi_change() from public, anon, authenticated;

do $$
declare table_name text;
begin
  foreach table_name in array array['strategies','annual_goals','department_goals','initiatives','kpis'] loop
    execute format('drop trigger if exists strategy_kpi_touch_updated_at on public.%I', table_name);
    execute format('create trigger strategy_kpi_touch_updated_at before update on public.%I for each row execute procedure private.touch_strategy_kpi_updated_at()', table_name);
    execute format('drop trigger if exists strategy_kpi_audit_change on public.%I', table_name);
    execute format('create trigger strategy_kpi_audit_change after insert or update on public.%I for each row execute procedure private.log_strategy_kpi_change()', table_name);
  end loop;
end $$;

create index if not exists strategies_workspace_status_title_idx on public.strategies (workspace_id, status, title);
create index if not exists annual_goals_strategy_status_year_idx on public.annual_goals (strategy_id, status, fiscal_year desc);
create index if not exists department_goals_annual_status_idx on public.department_goals (annual_goal_id, status);
create index if not exists initiatives_workspace_status_title_idx on public.initiatives (workspace_id, status, title);
create index if not exists kpis_workspace_status_name_idx on public.kpis (workspace_id, status, name);
create index if not exists kpis_owner_workspace_period_idx on public.kpis (owner_id, workspace_id, period_end);
