-- Keep RFQ, quotation, and contract history while allowing reversible register cleanup.
alter table public.rfq_requests add column if not exists archived_at timestamptz;
alter table public.quotations add column if not exists archived_at timestamptz;
alter table public.contracts add column if not exists archived_at timestamptz;
alter table public.quotation_items add column if not exists archived_at timestamptz;

create index if not exists rfq_workspace_active_created_idx
  on public.rfq_requests(workspace_id, created_at desc) where archived_at is null;
create index if not exists quotations_workspace_active_created_idx
  on public.quotations(workspace_id, created_at desc) where archived_at is null;
create index if not exists contracts_workspace_active_created_idx
  on public.contracts(workspace_id, created_at desc) where archived_at is null;
create index if not exists quotation_items_active_quote_line_idx
  on public.quotation_items(quotation_id, line_number) where archived_at is null;

comment on column public.rfq_requests.archived_at is 'Soft-archive timestamp; customer requests and their line items remain retained for history.';
comment on column public.quotations.archived_at is 'Soft-archive timestamp; commercial terms and versions remain retained for history.';
comment on column public.contracts.archived_at is 'Soft-archive timestamp; legal contract records and their versions remain retained for history.';
comment on column public.quotation_items.archived_at is 'Soft-archive timestamp; replaced draft lines remain retained for commercial audit history.';

-- Draft quotation header and all line items commit together. Submitted/approved records stay immutable here.
create or replace function public.save_quotation_draft(
  workspace_id_input uuid,
  quotation_id_input uuid,
  customer_id_input uuid,
  title_input text,
  currency_code_input text,
  vat_rate_input numeric,
  tax_inclusive_input boolean,
  payment_terms_input text,
  delivery_terms_input text,
  place_of_supply_input text,
  items_input jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_id uuid;
  item jsonb;
  line_no integer := 0;
  quantity_value numeric;
  unit_price_value numeric;
  line_base numeric;
  line_tax numeric;
  line_total_value numeric;
  subtotal_value numeric := 0;
  tax_value numeric := 0;
  total_value numeric := 0;
  currency_value text := upper(btrim(currency_code_input));
  title_value text := btrim(title_input);
begin
  if actor_id is null or not exists (
    select 1 from public.profiles profile
    where profile.id = actor_id and profile.account_type = 'staff' and profile.is_active
  ) then
    raise exception 'Active staff access is required' using errcode = '42501';
  end if;
  if workspace_id_input is null or not (select private.has_permission('quotation.create', workspace_id_input) or private.has_permission('quotation.edit', workspace_id_input)) then
    raise exception 'Quotation edit permission is required' using errcode = '42501';
  end if;
  if title_value = '' or length(title_value) > 180 or currency_value !~ '^[A-Z]{3}$'
    or vat_rate_input is null or vat_rate_input < 0 or vat_rate_input > 100
    or items_input is null or jsonb_typeof(items_input) <> 'array'
    or jsonb_array_length(items_input) < 1 or jsonb_array_length(items_input) > 50 then
    raise exception 'Quotation details are invalid' using errcode = '22023';
  end if;
  if customer_id_input is not null and not exists (
    select 1 from public.customers customer
    where customer.id = customer_id_input and customer.workspace_id = workspace_id_input and customer.archived_at is null
  ) then
    raise exception 'Customer must be active in this workspace' using errcode = '22023';
  end if;

  if quotation_id_input is null then
    if not (select private.has_permission('quotation.create', workspace_id_input)) then
      raise exception 'Quotation create permission is required' using errcode = '42501';
    end if;
    insert into public.quotations (
      workspace_id, quotation_number, customer_id, title, currency_code, status,
      vat_rate, tax_inclusive, payment_terms, delivery_terms, place_of_supply,
      subtotal, tax_amount, total_amount
    ) values (
      workspace_id_input,
      'BTNR-QTN-' || extract(year from (now() at time zone 'Africa/Addis_Ababa'))::integer::text || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      customer_id_input, title_value, currency_value, 'draft', vat_rate_input,
      coalesce(tax_inclusive_input, false), nullif(btrim(payment_terms_input), ''), nullif(btrim(delivery_terms_input), ''),
      coalesce(nullif(btrim(place_of_supply_input), ''), 'Addis Ababa, Ethiopia'), 0, 0, 0
    ) returning id into target_id;
  else
    select quotation.id into target_id
    from public.quotations quotation
    where quotation.id = quotation_id_input
      and quotation.workspace_id = workspace_id_input
      and quotation.status = 'draft'
      and quotation.archived_at is null
      and (select private.has_permission('quotation.edit', quotation.workspace_id))
    for update;
    if target_id is null then
      raise exception 'Only active draft quotations can be edited' using errcode = '42501';
    end if;
    update public.quotations set
      customer_id = customer_id_input,
      title = title_value,
      currency_code = currency_value,
      vat_rate = vat_rate_input,
      tax_inclusive = coalesce(tax_inclusive_input, false),
      payment_terms = nullif(btrim(payment_terms_input), ''),
      delivery_terms = nullif(btrim(delivery_terms_input), ''),
      place_of_supply = coalesce(nullif(btrim(place_of_supply_input), ''), 'Addis Ababa, Ethiopia'),
      updated_at = now()
    where id = target_id;
    update public.quotation_items set archived_at = now()
    where quotation_id = target_id and archived_at is null;
  end if;

  for item in select value from jsonb_array_elements(items_input) as entry(value) loop
    line_no := line_no + 1;
    if nullif(btrim(item ->> 'description'), '') is null or length(btrim(item ->> 'description')) > 500 then
      raise exception 'Every quotation line needs a description' using errcode = '22023';
    end if;
    begin
      quantity_value := (item ->> 'quantity')::numeric;
      unit_price_value := (item ->> 'unit_price')::numeric;
    exception when others then
      raise exception 'Quotation quantities and prices must be numeric' using errcode = '22023';
    end;
    if quantity_value is null or unit_price_value is null or quantity_value <= 0 or unit_price_value < 0 or quantity_value > 1000000000 or unit_price_value > 1000000000 then
      raise exception 'Quotation quantities and prices are out of range' using errcode = '22023';
    end if;
    line_base := round(quantity_value * unit_price_value, 2);
    if line_base > 999999999999.99 then
      raise exception 'Quotation line exceeds the supported currency amount' using errcode = '22003';
    end if;
    if coalesce(tax_inclusive_input, false) then
      line_tax := round(line_base - line_base / (1 + vat_rate_input / 100), 2);
      line_total_value := line_base;
      subtotal_value := subtotal_value + line_base - line_tax;
    else
      line_tax := round(line_base * vat_rate_input / 100, 2);
      line_total_value := line_base + line_tax;
      subtotal_value := subtotal_value + line_base;
    end if;
    tax_value := tax_value + line_tax;
    total_value := total_value + line_total_value;
    insert into public.quotation_items (quotation_id, line_number, item_type, description, quantity, unit_price, tax_rate, line_total)
    values (
      target_id,
      line_no,
      case when item ->> 'item_type' in ('product', 'fee', 'other') then item ->> 'item_type' else 'service' end,
      btrim(item ->> 'description'), quantity_value, unit_price_value, vat_rate_input, line_total_value
    );
  end loop;

  update public.quotations set
    subtotal = round(subtotal_value, 2),
    tax_amount = round(tax_value, 2),
    total_amount = round(total_value, 2),
    updated_at = now()
  where id = target_id;
  return target_id;
end;
$$;

revoke all on function public.save_quotation_draft(uuid, uuid, uuid, text, text, numeric, boolean, text, text, text, jsonb) from public, anon;
grant execute on function public.save_quotation_draft(uuid, uuid, uuid, text, text, numeric, boolean, text, text, text, jsonb) to authenticated;

