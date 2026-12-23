-- Keep signing request records inaccessible to authenticated clients. Storage
-- policy checks use narrowly scoped SECURITY DEFINER predicates instead of
-- subqueries that require exposing the signing table to all authenticated users.
revoke select on table public.employment_contract_signing_requests from authenticated, anon, public;

create or replace function private.employment_signing_file_locked(p_contract_id uuid, p_path text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employment_contract_signing_requests request
    where request.contract_id = p_contract_id
      and request.final_pdf_path = p_path
      and request.status in ('finalizing', 'completed')
  );
$$;

create or replace function private.employment_signing_file_authorized(p_contract_id uuid, p_path text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.employment_contract_signing_requests request
    join public.employment_contracts agreement on agreement.id = request.contract_id
    where request.contract_id = p_contract_id
      and request.final_pdf_path = p_path
      and request.status = 'finalizing'
      and request.company_actor = (select auth.uid())
      and (
        (request.company_action = 'sign' and (select private.has_permission('employment.contract.sign', agreement.workspace_id)))
        or (request.company_action = 'approve' and (select private.has_permission('employment.contract.approve', agreement.workspace_id)))
      )
  );
$$;
revoke all on function private.employment_signing_file_locked(uuid, text) from public, anon, authenticated;
revoke all on function private.employment_signing_file_authorized(uuid, text) from public, anon, authenticated;
grant execute on function private.employment_signing_file_locked(uuid, text) to authenticated;
grant execute on function private.employment_signing_file_authorized(uuid, text) to authenticated;

drop policy if exists "employment agreement private files read" on storage.objects;
create policy "employment agreement private files read" on storage.objects for select to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    join public.employees employee on employee.id = agreement.employee_id
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and (
        (select private.owns_employee(agreement.employee_id))
        or (select private.has_permission('employment.compensation.read', employee.workspace_id))
        or (select private.has_permission('employment.compensation.manage', employee.workspace_id))
        or (select private.has_permission('payroll.manage', employee.workspace_id))
        or exists(select 1 from public.employees signer where signer.id = agreement.signatory_employee_id and signer.profile_id = (select auth.uid()))
        or (select private.has_permission('hr.manage', employee.workspace_id))
        or private.employment_signing_file_authorized(agreement.id, objects.name)
      )
  ));

drop policy if exists "employment agreement private files upload" on storage.objects;
create policy "employment agreement private files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(objects.name))[1]
      and agreement.id::text = (storage.foldername(objects.name))[2]
      and (
        (objects.name like agreement.workspace_id::text || '/' || agreement.id::text || '/executed-%.pdf'
          and agreement.workflow_status = 'published'
          and private.employment_signing_file_authorized(agreement.id, objects.name))
        or (objects.name <> agreement.workspace_id::text || '/' || agreement.id::text || '/signed.pdf'
          and objects.name not like agreement.workspace_id::text || '/' || agreement.id::text || '/executed-%.pdf'
          and agreement.workflow_status in ('draft', 'approved', 'published')
          and (private.has_permission('employment.contract.manage', agreement.workspace_id)
            or private.has_permission('hr.manage', agreement.workspace_id)))
      )
  ));

drop policy if exists "employment agreement private files update" on storage.objects;
create policy "employment agreement private files update" on storage.objects for update to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(objects.name))[1]
      and agreement.id::text = (storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft', 'approved', 'published')
      and objects.name <> agreement.workspace_id::text || '/' || agreement.id::text || '/signed.pdf'
      and not private.employment_signing_file_locked(agreement.id, objects.name)
      and private.has_permission('employment.contract.manage', agreement.workspace_id)
  )) with check (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(objects.name))[1]
      and agreement.id::text = (storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft', 'approved', 'published')
      and objects.name <> agreement.workspace_id::text || '/' || agreement.id::text || '/signed.pdf'
      and not private.employment_signing_file_locked(agreement.id, objects.name)
      and private.has_permission('employment.contract.manage', agreement.workspace_id)
  ));

drop policy if exists "employment agreement private files delete" on storage.objects;
create policy "employment agreement private files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(objects.name))[1]
      and agreement.id::text = (storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft', 'approved', 'published')
      and objects.name <> agreement.workspace_id::text || '/' || agreement.id::text || '/signed.pdf'
      and not private.employment_signing_file_locked(agreement.id, objects.name)
      and private.has_permission('employment.contract.manage', agreement.workspace_id)
  ));

drop policy if exists tender_checklist_files_read on storage.objects;
create policy tender_checklist_files_read on storage.objects for select to authenticated
  using (bucket_id = 'betanor-tender-checklists' and exists (
    select 1 from public.tenders tender
    where tender.id::text = (storage.foldername(objects.name))[1]
      and (private.has_permission('tender.read', tender.workspace_id)
        or private.has_permission('tender.edit', tender.workspace_id))
  ));
