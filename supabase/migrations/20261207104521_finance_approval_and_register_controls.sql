-- Keep status transitions behind permission-checked, atomic finance actions.

drop policy if exists "finance staff update journal entries" on public.journal_entries;
create policy "finance staff update draft journal content" on public.journal_entries
  for update to authenticated
  using ((select private.has_permission('finance.create', workspace_id)) and status = 'draft')
  with check ((select private.has_permission('finance.create', workspace_id)) and status = 'draft');

revoke update on public.journal_entries from authenticated;
grant update (entry_date, memo) on public.journal_entries to authenticated;

create or replace function public.finance_post_manual_journal(p_entry_id uuid, p_workspace_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_status text;
begin
  if (select auth.uid()) is null
    or not coalesce((select private.has_permission('finance.approve', p_workspace_id)), false)
  then
    raise exception using errcode = '42501', message = 'Finance approval permission is required';
  end if;

  select status into entry_status
    from public.journal_entries
   where id = p_entry_id and workspace_id = p_workspace_id
   for update;

  if not found or entry_status <> 'draft' then
    raise exception using errcode = '42501', message = 'Only a draft journal in this workspace can be posted';
  end if;

  update public.journal_entries
     set status = 'posted', posted_by = (select auth.uid())
   where id = p_entry_id and workspace_id = p_workspace_id and status = 'draft';

  return found;
end;
$$;
revoke all on function public.finance_post_manual_journal(uuid, uuid) from public, anon;
grant execute on function public.finance_post_manual_journal(uuid, uuid) to authenticated;

drop policy if exists "finance staff delete unused accounts" on public.chart_of_accounts;
create policy "finance staff delete unused accounts" on public.chart_of_accounts
  for delete to authenticated
  using (
    (select private.has_permission('finance.create', workspace_id))
    and not exists (
      select 1 from public.journal_entry_lines line where line.account_id = chart_of_accounts.id
    )
  );

-- Posted budgets keep their baseline; approvals use a row lock and a dedicated transition.
revoke update on public.budgets from authenticated;
grant update (fiscal_year, planned_amount, currency_code, department_id, project_id, category_id, updated_at)
  on public.budgets to authenticated;
grant delete on public.budgets to authenticated;
drop policy if exists "finance staff delete draft budgets" on public.budgets;
create policy "finance staff delete draft budgets" on public.budgets
  for delete to authenticated
  using ((select private.has_permission('finance.create', workspace_id)) and status = 'draft');

create or replace function public.finance_approve_budget(p_budget_id uuid, p_workspace_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare budget_status public.approval_status;
begin
  if (select auth.uid()) is null
    or not coalesce((select private.has_permission('finance.approve', p_workspace_id)), false)
  then
    raise exception using errcode = '42501', message = 'Finance approval permission is required';
  end if;

  select status into budget_status
    from public.budgets
   where id = p_budget_id and workspace_id = p_workspace_id
   for update;

  if not found or budget_status <> 'draft' then
    raise exception using errcode = '42501', message = 'Only a draft budget in this workspace can be approved';
  end if;

  update public.budgets set status = 'approved', updated_at = now()
   where id = p_budget_id and workspace_id = p_workspace_id and status = 'draft';
  return found;
end;
$$;
revoke all on function public.finance_approve_budget(uuid, uuid) from public, anon;
grant execute on function public.finance_approve_budget(uuid, uuid) to authenticated;

-- Approval outcome and its audit row are one transaction and cannot be forged as two requests.
create or replace function public.finance_decide_expense(
  p_expense_id uuid,
  p_workspace_id uuid,
  p_decision public.approval_status,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  expense_status public.approval_status;
  approver_id uuid;
begin
  if (select auth.uid()) is null
    or not coalesce((select private.has_permission('finance.approve', p_workspace_id)), false)
  then
    raise exception using errcode = '42501', message = 'Finance approval permission is required';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception using errcode = '22023', message = 'Choose approve or return for correction';
  end if;
  if length(coalesce(p_note, '')) > 1000 then
    raise exception using errcode = '22023', message = 'Review notes cannot exceed 1,000 characters';
  end if;

  select status into expense_status
    from public.expenses
   where id = p_expense_id and workspace_id = p_workspace_id
   for update;
  if not found or expense_status not in ('submitted', 'in_review') then
    raise exception using errcode = '42501', message = 'Only a submitted expense in this workspace can be reviewed';
  end if;

  select id into approver_id from public.employees
   where profile_id = (select auth.uid()) and workspace_id = p_workspace_id
   limit 1;

  update public.expenses set status = p_decision, updated_at = now()
   where id = p_expense_id and workspace_id = p_workspace_id;
  insert into public.expense_approvals (expense_id, approver_id, decision, note)
  values (p_expense_id, approver_id, p_decision, nullif(btrim(p_note), ''));
  return true;
end;
$$;
revoke all on function public.finance_decide_expense(uuid, uuid, public.approval_status, text) from public, anon;
grant execute on function public.finance_decide_expense(uuid, uuid, public.approval_status, text) to authenticated;

revoke update on public.expenses from authenticated;
grant update (
  department_id, project_id, customer_id, category_id, vendor_id, expense_date, amount,
  currency_code, description, receipt_path, withholding_base_amount, withholding_rate,
  withholding_amount, withholding_certificate_number, withholding_certificate_date, updated_at
) on public.expenses to authenticated;

create or replace function public.finance_submit_expense(p_expense_id uuid, p_workspace_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  expense_status public.approval_status;
  requester_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'Sign in is required';
  end if;
  select status, requested_by into expense_status, requester_id
    from public.expenses
   where id = p_expense_id and workspace_id = p_workspace_id
   for update;
  if not found or expense_status <> 'draft' then
    raise exception using errcode = '42501', message = 'Only a draft expense in this workspace can be submitted';
  end if;
  if not coalesce((select private.has_permission('finance.create', p_workspace_id)), false)
    and not (
      coalesce((select private.has_permission('expense.request', p_workspace_id)), false)
      and (select private.owns_employee(requester_id))
    )
  then
    raise exception using errcode = '42501', message = 'Expense submission permission is required';
  end if;
  update public.expenses set status = 'submitted', updated_at = now()
   where id = p_expense_id and workspace_id = p_workspace_id and status = 'draft';
  return found;
end;
$$;
revoke all on function public.finance_submit_expense(uuid, uuid) from public, anon;
grant execute on function public.finance_submit_expense(uuid, uuid) to authenticated;

grant delete on public.expenses to authenticated;
drop policy if exists "finance staff delete draft expenses" on public.expenses;
create policy "finance staff delete draft expenses" on public.expenses
  for delete to authenticated
  using (
    status = 'draft'
    and (
      (select private.has_permission('finance.create', workspace_id))
      or ((select private.has_permission('expense.request', workspace_id)) and (select private.owns_employee(requested_by)))
    )
  );

create index if not exists journal_entries_workspace_status_date_idx
  on public.journal_entries(workspace_id, status, entry_date desc, id desc);
create index if not exists expenses_workspace_status_date_idx
  on public.expenses(workspace_id, status, expense_date desc, id desc);
create index if not exists budgets_workspace_year_status_idx
  on public.budgets(workspace_id, fiscal_year desc, status);

create or replace function public.finance_budget_actual_total(p_workspace_id uuid, p_fiscal_year integer)
returns numeric
language plpgsql
security invoker
set search_path = ''
as $$
declare
  fiscal_month integer;
  fiscal_day integer;
  start_date date;
  next_start_date date;
begin
  if not coalesce((select private.has_permission('finance.read', p_workspace_id)), false) then
    raise exception using errcode = '42501', message = 'Finance read permission is required';
  end if;
  if p_fiscal_year < 1900 or p_fiscal_year > 9998 then
    raise exception using errcode = '22023', message = 'Fiscal year is outside the supported range';
  end if;

  select least(greatest(coalesce(max(fiscal_year_start_month), 7), 1), 12)::integer,
         least(greatest(coalesce(max(fiscal_year_start_day), 1), 1), 31)::integer
    into fiscal_month, fiscal_day
    from public.workspace_finance_settings
   where workspace_id = p_workspace_id;

  start_date := make_date(p_fiscal_year, fiscal_month, least(
    fiscal_day,
    extract(day from (date_trunc('month', make_date(p_fiscal_year, fiscal_month, 1)) + interval '1 month - 1 day'))::integer
  ));
  next_start_date := make_date(p_fiscal_year + 1, fiscal_month, least(
    fiscal_day,
    extract(day from (date_trunc('month', make_date(p_fiscal_year + 1, fiscal_month, 1)) + interval '1 month - 1 day'))::integer
  ));

  return coalesce((
    select sum(expense.amount)
      from public.expenses expense
     where expense.workspace_id = p_workspace_id
       and expense.status = 'approved'
       and expense.expense_date >= start_date
       and expense.expense_date < next_start_date
  ), 0)::numeric;
end;
$$;
revoke all on function public.finance_budget_actual_total(uuid, integer) from public, anon;
grant execute on function public.finance_budget_actual_total(uuid, integer) to authenticated;

create or replace function public.finance_budget_period_summary(p_workspace_id uuid, p_fiscal_year integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not coalesce((select private.has_permission('finance.read', p_workspace_id)), false) then
    raise exception using errcode = '42501', message = 'Finance read permission is required';
  end if;
  select jsonb_build_object(
    'approved_plan', coalesce(sum(budget.planned_amount) filter (where budget.status = 'approved'), 0),
    'draft_plan', coalesce(sum(budget.planned_amount) filter (where budget.status = 'draft'), 0),
    'approved_spend', public.finance_budget_actual_total(p_workspace_id, p_fiscal_year)
  ) into result
  from public.budgets budget
  where budget.workspace_id = p_workspace_id and budget.fiscal_year = p_fiscal_year;
  return coalesce(result, '{}'::jsonb);
end;
$$;
revoke all on function public.finance_budget_period_summary(uuid, integer) from public, anon;
grant execute on function public.finance_budget_period_summary(uuid, integer) to authenticated;
