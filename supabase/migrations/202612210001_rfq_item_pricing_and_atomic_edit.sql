-- RFQ exports and editable, priced request line items.

alter table public.rfq_requests
  add column if not exists currency_code text not null default 'ETB';

alter table public.rfq_requests
  drop constraint if exists rfq_requests_currency_code_check;
alter table public.rfq_requests
  add constraint rfq_requests_currency_code_check
  check (currency_code ~ '^[A-Z]{3}$');

alter table public.rfq_items
  add column if not exists unit_price numeric(14,2) not null default 0,
  add column if not exists line_number integer not null default 0;

alter table public.rfq_items
  drop constraint if exists rfq_items_quantity_positive_check;
alter table public.rfq_items
  add constraint rfq_items_quantity_positive_check check (quantity > 0);

alter table public.rfq_items
  drop constraint if exists rfq_items_unit_price_nonnegative_check;
alter table public.rfq_items
  add constraint rfq_items_unit_price_nonnegative_check check (unit_price >= 0);

alter table public.rfq_items
  drop constraint if exists rfq_items_line_number_nonnegative_check;
alter table public.rfq_items
  add constraint rfq_items_line_number_nonnegative_check check (line_number >= 0);

create index if not exists rfq_items_rfq_line_idx
  on public.rfq_items (rfq_id, line_number, created_at, id);

-- Replace an RFQ's line items in one transaction. Browser roles cannot delete or
-- move a line item directly; this function checks the current caller's RFQ RBAC.
create or replace function public.replace_rfq_items(
  p_rfq_id uuid,
  p_items jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_workspace_id uuid;
  item jsonb;
  item_description text;
  item_quantity numeric;
  item_unit text;
  item_price numeric;
  item_specs jsonb;
  next_line integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in is required.' using errcode = '28000';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 100 then
    raise exception 'Provide no more than 100 RFQ items.' using errcode = '22023';
  end if;

  select r.workspace_id into target_workspace_id
  from public.rfq_requests r
  where r.id = p_rfq_id and r.archived_at is null
  for update;

  if target_workspace_id is null
     or not (select private.has_permission('rfq.write', target_workspace_id)) then
    raise exception 'You do not have permission to edit these RFQ items.' using errcode = '42501';
  end if;

  delete from public.rfq_items where rfq_id = p_rfq_id;

  for item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    item_description := trim(coalesce(item ->> 'description', ''));
    item_quantity := coalesce(nullif(item ->> 'quantity', '')::numeric, 1);
    item_price := coalesce(nullif(item ->> 'unit_price', '')::numeric, 0);
    item_unit := nullif(trim(coalesce(item ->> 'unit', '')), '');
    item_specs := case when jsonb_typeof(item -> 'specifications') = 'object' then item -> 'specifications' else '{}'::jsonb end;

    if length(item_description) < 2 or length(item_description) > 500
       or item_quantity <= 0 or item_quantity > 1000000
       or item_price < 0 or item_price > 999999999999.99
       or (item_unit is not null and length(item_unit) > 40)
       or jsonb_typeof(item_specs) <> 'object' then
      raise exception 'An RFQ line item contains invalid values.' using errcode = '22023';
    end if;

    next_line := next_line + 1;
    insert into public.rfq_items (rfq_id, line_number, description, quantity, unit, unit_price, specifications)
    values (p_rfq_id, next_line, item_description, item_quantity, item_unit, item_price, item_specs);
  end loop;
end;
$$;

revoke all on function public.replace_rfq_items(uuid, jsonb) from public, anon;
grant execute on function public.replace_rfq_items(uuid, jsonb) to authenticated;

comment on column public.rfq_requests.currency_code is 'ISO 4217 currency used for the RFQ item prices; defaults to Ethiopian birr.';
comment on column public.rfq_items.unit_price is 'Requested or estimated unit price for RFQ export and review.';
comment on column public.rfq_items.line_number is 'Display order for an editable RFQ item schedule; legacy public submissions may retain zero and are ordered by creation time.';
