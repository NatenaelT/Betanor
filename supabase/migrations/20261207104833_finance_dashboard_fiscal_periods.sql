create or replace function public.finance_dashboard_summary(
  p_workspace_id uuid,
  p_today date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_workspace_id is null or p_today is null or not private.has_permission('finance.read', p_workspace_id) then
    raise exception 'Not authorized to read finance dashboard.' using errcode = '42501';
  end if;

  with settings as materialized (
    select
      coalesce(max(s.default_vat_rate), 15)::numeric as default_vat_rate,
      coalesce(max(s.default_payment_terms_days), 30)::integer as default_payment_terms_days,
      least(greatest(coalesce(max(s.fiscal_year_start_month), 7), 1), 12)::integer as fiscal_start_month,
      least(greatest(coalesce(max(s.fiscal_year_start_day), 1), 1), 31)::integer as fiscal_start_day
    from public.workspace_finance_settings s
    where s.workspace_id = p_workspace_id
  ), fiscal_year as (
    select
      s.*,
      (extract(year from p_today)::integer - case when p_today < make_date(
        extract(year from p_today)::integer,
        s.fiscal_start_month,
        least(s.fiscal_start_day, extract(day from (date_trunc('month', make_date(extract(year from p_today)::integer, s.fiscal_start_month, 1)) + interval '1 month - 1 day'))::integer)
      ) then 1 else 0 end)::integer as fiscal_year
    from settings s
  ), fiscal as (
    select
      f.*,
      make_date(f.fiscal_year, f.fiscal_start_month, least(
        f.fiscal_start_day,
        extract(day from (date_trunc('month', make_date(f.fiscal_year, f.fiscal_start_month, 1)) + interval '1 month - 1 day'))::integer
      )) as fiscal_start_date,
      make_date(f.fiscal_year + 1, f.fiscal_start_month, least(
        f.fiscal_start_day,
        extract(day from (date_trunc('month', make_date(f.fiscal_year + 1, f.fiscal_start_month, 1)) + interval '1 month - 1 day'))::integer
      )) as next_fiscal_start_date
    from fiscal_year f
  ), payments_by_invoice as (
    select
      p.invoice_id,
      coalesce(sum(p.amount), 0)::numeric as cash_amount,
      coalesce(sum(p.withholding_amount), 0)::numeric as withholding_amount
    from public.payments p
    join public.invoices invoice on invoice.id = p.invoice_id and invoice.workspace_id = p_workspace_id
    group by p.invoice_id
  ), invoice_rows as (
    select
      invoice.id,
      invoice.invoice_number,
      invoice.issued_on,
      invoice.due_on,
      invoice.status,
      invoice.total_amount::numeric as total_amount,
      invoice.tax_amount::numeric as tax_amount,
      coalesce(payments.cash_amount, 0)::numeric as cash_amount,
      coalesce(payments.withholding_amount, 0)::numeric as withholding_amount,
      greatest(invoice.total_amount::numeric - coalesce(payments.cash_amount, 0) - coalesce(payments.withholding_amount, 0), 0)::numeric as outstanding_amount,
      customer.name as customer_name
    from public.invoices invoice
    left join payments_by_invoice payments on payments.invoice_id = invoice.id
    left join public.customers customer on customer.id = invoice.customer_id
    where invoice.workspace_id = p_workspace_id
  ), posted_invoices as (
    select * from invoice_rows where status not in ('draft', 'cancelled')
  ), invoice_summary as (
    select
      coalesce(sum(total_amount), 0)::numeric as invoiced,
      coalesce(sum(cash_amount + withholding_amount), 0)::numeric as received,
      coalesce(sum(cash_amount), 0)::numeric as cash_collected,
      coalesce(sum(withholding_amount), 0)::numeric as customer_withholding,
      coalesce(sum(outstanding_amount), 0)::numeric as outstanding,
      count(*) filter (where due_on < p_today and outstanding_amount > 0)::integer as overdue_count,
      coalesce(sum(outstanding_amount) filter (where due_on < p_today and outstanding_amount > 0), 0)::numeric as overdue_amount,
      coalesce(sum(tax_amount), 0)::numeric as vat_collected,
      coalesce(sum(tax_amount) filter (where issued_on >= fiscal.fiscal_start_date and issued_on <= p_today), 0)::numeric as period_vat
    from posted_invoices
    cross join fiscal
  ), aging_rows as (
    select bucket.sort_order, bucket.name, count(invoice.id)::integer as invoice_count,
      coalesce(sum(invoice.outstanding_amount), 0)::numeric as amount
    from (values (1, 'Current'), (2, '1–30 days'), (3, '31–60 days'), (4, 'Over 60 days')) as bucket(sort_order, name)
    left join posted_invoices invoice on
      (bucket.sort_order = 1 and (invoice.due_on is null or invoice.due_on >= p_today)) or
      (bucket.sort_order = 2 and invoice.due_on < p_today and invoice.due_on >= p_today - 30) or
      (bucket.sort_order = 3 and invoice.due_on < p_today - 30 and invoice.due_on >= p_today - 60) or
      (bucket.sort_order = 4 and invoice.due_on < p_today - 60)
    group by bucket.sort_order, bucket.name
  ), expense_summary as (
    select
      coalesce(sum(expense.amount) filter (where expense.status = 'approved' and expense.expense_date >= fiscal.fiscal_start_date and expense.expense_date <= p_today), 0)::numeric as actual_spend,
      count(*) filter (where expense.status = 'approved' and expense.expense_date >= fiscal.fiscal_start_date and expense.expense_date <= p_today)::integer as approved_expense_count,
      coalesce(sum(expense.withholding_amount) filter (where expense.status = 'approved' and expense.expense_date >= fiscal.fiscal_start_date and expense.expense_date <= p_today), 0)::numeric as supplier_withholding,
      coalesce(sum(expense.amount) filter (where expense.status = 'approved' and expense.expense_date >= date_trunc('month', p_today)::date and expense.expense_date <= p_today), 0)::numeric as month_spend,
      count(*) filter (where expense.status in ('submitted', 'in_review'))::integer as pending_expense_count,
      coalesce(sum(expense.amount) filter (where expense.status in ('submitted', 'in_review')), 0)::numeric as pending_expense_total
    from public.expenses expense
    cross join fiscal
    where expense.workspace_id = p_workspace_id
  ), budget_summary as (
    select coalesce(sum(budget.planned_amount) filter (where budget.status = 'approved'), 0)::numeric as planned
    from public.budgets budget
    cross join fiscal
    where budget.workspace_id = p_workspace_id and budget.fiscal_year = fiscal.fiscal_year
  ), recent_invoices as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', recent.id,
      'invoice_number', recent.invoice_number,
      'issued_on', recent.issued_on,
      'due_on', recent.due_on,
      'status', recent.status,
      'customer_name', recent.customer_name,
      'outstanding', recent.outstanding_amount
    ) order by recent.issued_on desc, recent.invoice_number desc), '[]'::jsonb) as items
    from (
      select * from posted_invoices order by issued_on desc, invoice_number desc limit 6
    ) recent
  )
  select jsonb_build_object(
    'fiscal_year', fiscal.fiscal_year,
    'fiscal_start_month', fiscal.fiscal_start_month,
    'fiscal_start_day', fiscal.fiscal_start_day,
    'default_vat_rate', fiscal.default_vat_rate,
    'default_payment_terms_days', fiscal.default_payment_terms_days,
    'invoiced', invoice_summary.invoiced,
    'received', invoice_summary.received,
    'cash_collected', invoice_summary.cash_collected,
    'customer_withholding', invoice_summary.customer_withholding,
    'outstanding', invoice_summary.outstanding,
    'overdue_count', invoice_summary.overdue_count,
    'overdue_amount', invoice_summary.overdue_amount,
    'supplier_withholding', expense_summary.supplier_withholding,
    'approved_expense_count', expense_summary.approved_expense_count,
    'month_spend', expense_summary.month_spend,
    'pending_expense_count', expense_summary.pending_expense_count,
    'pending_expense_total', expense_summary.pending_expense_total,
    'planned', budget_summary.planned,
    'actual_spend', expense_summary.actual_spend,
    'vat_collected', invoice_summary.vat_collected,
    'period_vat', invoice_summary.period_vat,
    'collection_rate', case when invoice_summary.invoiced > 0 then round(invoice_summary.received / invoice_summary.invoiced * 100) else null end,
    'aging', (select jsonb_agg(jsonb_build_object('name', age.name, 'amount', age.amount, 'invoice_count', age.invoice_count) order by age.sort_order) from aging_rows age),
    'latest_invoices', recent_invoices.items
  ) into result
  from fiscal
  cross join invoice_summary
  cross join expense_summary
  cross join budget_summary
  cross join recent_invoices;

  return result;
end;
$$;

revoke all on function public.finance_dashboard_summary(uuid, date) from public, anon;
grant execute on function public.finance_dashboard_summary(uuid, date) to authenticated;
