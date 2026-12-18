-- Allow an authorized employee or HR/management user to inspect an immutable
-- contract snapshot without granting direct SELECT on historical salary JSON.
create or replace function public.get_employment_contract_version_snapshot(p_version_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  version_row public.employment_contract_versions%rowtype;
  agreement public.employment_contracts%rowtype;
  snapshot_value jsonb;
begin
  select * into version_row
  from public.employment_contract_versions
  where id = p_version_id;
  if version_row.id is null then
    raise exception 'Agreement version not found.' using errcode = 'P0002';
  end if;

  select * into agreement
  from public.employment_contracts
  where id = version_row.contract_id;
  if agreement.id is null or not (
    private.owns_employee(agreement.employee_id)
    or private.has_permission('employment.contract.read_all', agreement.workspace_id)
    or private.has_permission('employment.contract.manage', agreement.workspace_id)
    or private.has_permission('hr.read', agreement.workspace_id)
    or private.has_permission('hr.manage', agreement.workspace_id)
    or private.has_permission('employment.contract.sign', agreement.workspace_id)
    or exists (
      select 1 from public.employees signer
      where signer.id = agreement.signatory_employee_id
        and signer.profile_id = (select auth.uid())
    )
  ) then
    raise exception 'You do not have access to this agreement version.' using errcode = '42501';
  end if;

  snapshot_value := version_row.snapshot;
  if not (
    private.owns_employee(agreement.employee_id)
    or private.has_permission('employment.compensation.read', agreement.workspace_id)
    or private.has_permission('employment.compensation.manage', agreement.workspace_id)
    or private.has_permission('payroll.manage', agreement.workspace_id)
    or private.has_permission('hr.manage', agreement.workspace_id)
  ) then
    snapshot_value := snapshot_value - 'salary_amount';
  end if;

  return jsonb_build_object(
    'id', version_row.id,
    'version_number', version_row.version_number,
    'event_type', version_row.event_type,
    'content_hash', version_row.content_hash,
    'actor_id', version_row.actor_id,
    'created_at', version_row.created_at,
    'snapshot', snapshot_value
  );
end;
$$;

revoke all on function public.get_employment_contract_version_snapshot(uuid) from public, anon;
grant execute on function public.get_employment_contract_version_snapshot(uuid) to authenticated;

-- Effective-dated statutory settings can be corrected or removed only before
-- their effective date. Historical payroll rules remain immutable.
grant update, delete on public.employment_statutory_rules to authenticated;
drop policy if exists "employment statutory rules update future" on public.employment_statutory_rules;
create policy "employment statutory rules update future" on public.employment_statutory_rules
  for update to authenticated
  using (
    (select private.has_permission('employment.statutory.manage', workspace_id))
    and effective_from > (now() at time zone 'Africa/Addis_Ababa')::date
  )
  with check (
    (select private.has_permission('employment.statutory.manage', workspace_id))
    and effective_from > (now() at time zone 'Africa/Addis_Ababa')::date
  );
drop policy if exists "employment statutory rules delete future" on public.employment_statutory_rules;
create policy "employment statutory rules delete future" on public.employment_statutory_rules
  for delete to authenticated
  using (
    (select private.has_permission('employment.statutory.manage', workspace_id))
    and effective_from > (now() at time zone 'Africa/Addis_Ababa')::date
  );
drop trigger if exists audit_employment_statutory_rules_change on public.employment_statutory_rules;
create trigger audit_employment_statutory_rules_change
  after insert or update or delete on public.employment_statutory_rules
  for each row execute function private.audit_employment_record_change();
