create or replace function public.finance_record_invoice_payment(
  p_workspace_id uuid,
  p_invoice_id uuid,
  p_received_on date,
  p_cash_amount numeric,
  p_withholding_base numeric,
  p_withholding_rate numeric,
  p_certificate_number text,
  p_certificate_date date,
  p_method text,
  p_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invoice_total numeric;
  invoice_status text;
  settled_total numeric;
  withholding_total numeric;
  saved_payment_id uuid;
begin
  if (select auth.uid()) is null
    or not coalesce((select private.has_permission('finance.create', p_workspace_id)), false)
  then
    raise exception using errcode = '42501', message = 'Finance create permission is required';
  end if;

  if p_workspace_id is null
    or p_invoice_id is null
    or p_received_on is null
    or p_cash_amount is null
    or p_withholding_base is null
    or p_withholding_rate is null
    or p_cash_amount < 0
    or p_withholding_base < 0
    or p_withholding_rate < 0
    or p_withholding_rate > 100
    or p_cash_amount > 999999999999.99
    or p_withholding_base > 999999999999.99
    or p_cash_amount <> round(p_cash_amount, 2)
    or p_withholding_base <> round(p_withholding_base, 2)
    or p_withholding_rate <> round(p_withholding_rate, 4)
    or length(coalesce(p_certificate_number, '')) > 160
    or length(coalesce(p_method, '')) > 80
    or length(coalesce(p_reference, '')) > 160
  then
    raise exception using errcode = '22023', message = 'Receipt values are invalid';
  end if;

  select invoice.total_amount, invoice.status::text
    into invoice_total, invoice_status
    from public.invoices invoice
   where invoice.id = p_invoice_id
     and invoice.workspace_id = p_workspace_id
   for update;

  if not found then
    raise exception using errcode = '42501', message = 'Invoice is not available in this workspace';
  end if;
  if invoice_status not in ('submitted', 'in_review', 'approved') then
    raise exception using errcode = '22023', message = 'Receipts can be recorded after invoice submission';
  end if;

  withholding_total := round(p_withholding_base * p_withholding_rate / 100, 2);
  if p_cash_amount + withholding_total <= 0 then
    raise exception using errcode = '22023', message = 'A receipt must include cash or withholding';
  end if;

  select coalesce(sum(payment.amount + payment.withholding_amount), 0)
    into settled_total
    from public.payments payment
   where payment.invoice_id = p_invoice_id;

  if p_cash_amount + withholding_total > invoice_total - settled_total then
    raise exception using errcode = '22023', message = 'Receipt exceeds the outstanding balance';
  end if;

  insert into public.payments (
    invoice_id,
    received_on,
    amount,
    withholding_base_amount,
    withholding_rate,
    withholding_amount,
    withholding_certificate_number,
    withholding_certificate_date,
    currency_code,
    method,
    reference
  ) values (
    p_invoice_id,
    p_received_on,
    p_cash_amount,
    p_withholding_base,
    p_withholding_rate,
    withholding_total,
    nullif(btrim(p_certificate_number), ''),
    p_certificate_date,
    'ETB',
    nullif(btrim(p_method), ''),
    nullif(btrim(p_reference), '')
  ) returning id into saved_payment_id;

  return saved_payment_id;
end;
$$;

revoke all on function public.finance_record_invoice_payment(uuid, uuid, date, numeric, numeric, numeric, text, date, text, text) from public, anon;
grant execute on function public.finance_record_invoice_payment(uuid, uuid, date, numeric, numeric, numeric, text, date, text, text) to authenticated;
