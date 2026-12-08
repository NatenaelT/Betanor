-- Tender history is retained once a record leaves draft status. Keep the
-- attachment cleanup guard and make the draft-only rule enforceable in SQL.
drop policy if exists tender_delete on public.tenders;
create policy tender_delete on public.tenders
  for delete to authenticated
  using ((select private.has_permission('tender.delete', workspace_id)) and status = 'DRAFT');

create or replace function private.prevent_tender_delete_with_checklist_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status <> 'DRAFT' then
    raise exception 'Only draft tenders can be deleted. Update or cancel other tenders to preserve their history.'
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.tender_requirements requirement
    where requirement.tender_id = old.id
      and requirement.attachment_path is not null
  ) then
    raise exception 'Remove tender checklist attachments before deleting this tender.'
      using errcode = '23503';
  end if;

  return old;
end;
$$;
