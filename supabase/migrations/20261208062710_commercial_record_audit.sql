-- Preserve server-side audit entries for RFQ, contract, and quotation-line changes.
create or replace function private.log_commercial_record_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_workspace_id uuid;
  event_reference text;
  event_status text;
  event_archive text;
begin
  if tg_table_name = 'contracts' then
    event_workspace_id := new.workspace_id;
    event_reference := coalesce(new.contract_number, new.title, '');
    event_status := coalesce(new.status::text, '');
    event_archive := new.archived_at::text;
  elsif tg_table_name = 'rfq_requests' then
    event_workspace_id := new.workspace_id;
    event_reference := coalesce(new.reference, '');
    event_status := coalesce(new.status::text, '');
    event_archive := new.archived_at::text;
  elsif tg_table_name = 'quotation_items' then
    select quotation.workspace_id into event_workspace_id
    from public.quotations quotation where quotation.id = new.quotation_id;
    event_reference := new.quotation_id::text;
    event_status := '';
    event_archive := new.archived_at::text;
  else
    raise exception 'Unsupported commercial audit source';
  end if;

  insert into public.audit_events (workspace_id, actor_id, entity_type, entity_id, action, payload)
  values (
    event_workspace_id,
    (select auth.uid()),
    tg_table_name,
    new.id,
    lower(tg_op),
    jsonb_build_object('reference', event_reference, 'status', event_status, 'archived_at', event_archive)
  );
  return new;
end;
$$;

revoke all on function private.log_commercial_record_change() from public, anon, authenticated;

create trigger commercial_contract_audit_change
  after insert or update on public.contracts
  for each row execute procedure private.log_commercial_record_change();

create trigger commercial_rfq_audit_change
  after insert or update on public.rfq_requests
  for each row execute procedure private.log_commercial_record_change();

create trigger commercial_quotation_item_audit_change
  after insert or update on public.quotation_items
  for each row execute procedure private.log_commercial_record_change();
