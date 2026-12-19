-- Let a person who received one employee-specific invitation use that same
-- link to download the final PDF after company execution. The stored PDF stays
-- private; the link only returns a short-lived signed URL for that one file.

alter table public.employment_contract_signing_requests
  add column if not exists final_pdf_download_url text,
  add column if not exists final_pdf_download_expires_at timestamptz;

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
        or exists(select 1 from public.employees signer where signer.id=agreement.signatory_employee_id and signer.profile_id=(select auth.uid()))
        or (select private.has_permission('hr.manage', employee.workspace_id))
        or exists (
          select 1 from public.employment_contract_signing_requests signing_request
          where signing_request.contract_id = agreement.id
            and signing_request.final_pdf_path = storage.objects.name
            and signing_request.status = 'finalizing'
            and signing_request.company_actor = (select auth.uid())
            and (
              (signing_request.company_action = 'sign' and (select private.has_permission('employment.contract.sign', agreement.workspace_id)))
              or (signing_request.company_action = 'approve' and (select private.has_permission('employment.contract.approve', agreement.workspace_id)))
            )
        )
      )
  ));

create or replace function public.get_employment_contract_signing_request(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare request public.employment_contract_signing_requests%rowtype;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
  select * into request from public.employment_contract_signing_requests where token_hash=p_token_hash;
  if request.id is null then return jsonb_build_object('status','invalid'); end if;
  if request.status='pending' and request.expires_at>now() then
    return jsonb_build_object('status','pending','request_id',request.id,'employee_name',request.employee_name,
      'employee_email',request.employee_email,'agreement',request.agreement_snapshot,
      'employee',request.employee_snapshot,'signatory',request.signatory_snapshot,'workspace',request.workspace_snapshot,
      'expires_at',request.expires_at,'draft_pdf_hash',request.draft_pdf_hash);
  end if;
  if request.status='pending' and request.expires_at<=now() then return jsonb_build_object('status','expired'); end if;
  if request.status in ('employee_signed','finalizing') then
    return jsonb_build_object('status','employee_signed','employee_name',request.employee_name,
      'employee_email',request.employee_email,'contract_number',request.agreement_snapshot->>'contract_number',
      'agreement_title',request.agreement_snapshot->>'title');
  end if;
  if request.status='completed' then
    if request.final_pdf_download_url is null or request.final_pdf_download_expires_at<=now() then
      return jsonb_build_object('status','expired');
    end if;
    return jsonb_build_object('status','completed','employee_name',request.employee_name,
      'employee_email',request.employee_email,'contract_number',request.agreement_snapshot->>'contract_number',
      'agreement_title',request.agreement_snapshot->>'title','company_action',request.company_action,
      'company_signer_name',request.company_signer_name,'company_signed_at',request.company_signed_at,
      'final_pdf_download_url',request.final_pdf_download_url,
      'final_pdf_download_expires_at',request.final_pdf_download_expires_at);
  end if;
  if request.status='revoked' then return jsonb_build_object('status','revoked'); end if;
  return jsonb_build_object('status','invalid');
end;
$$;

revoke all on function public.get_employment_contract_signing_request(text) from public;
grant execute on function public.get_employment_contract_signing_request(text) to anon,authenticated;

drop function if exists public.complete_employment_contract_company_execution(uuid,uuid,text);
create function public.complete_employment_contract_company_execution(
  p_contract_id uuid,
  p_request_id uuid,
  p_final_pdf_hash text,
  p_final_pdf_download_url text,
  p_download_url_expires_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; request public.employment_contract_signing_requests%rowtype;
  final_path text; expected_url_prefix text;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id for update;
  select * into request from public.employment_contract_signing_requests where id=p_request_id and contract_id=p_contract_id for update;
  if agreement.id is null or request.id is null or agreement.workflow_status<>'published' or request.status<>'finalizing'
    or request.company_actor<>auth.uid() or request.employee_signed_at is null
    or p_final_pdf_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'The agreement is not ready for company execution.' using errcode='42501';
  end if;
  if (request.company_action='sign' and not private.has_permission('employment.contract.sign',agreement.workspace_id))
    or (request.company_action='approve' and not private.has_permission('employment.contract.approve',agreement.workspace_id)) then
    raise exception 'The signer no longer has the required permission.' using errcode='42501';
  end if;
  final_path:=request.final_pdf_path;
  if final_path !~ ('^'||agreement.workspace_id::text||'/'||agreement.id::text||'/executed-[0-9a-f-]{36}[.]pdf$') then
    raise exception 'The final agreement file path is invalid.' using errcode='22023';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='betanor-employment-contracts' and name=final_path) then
    raise exception 'The final branded agreement PDF must be saved in private storage first.' using errcode='22023';
  end if;
  expected_url_prefix := 'https://rtoiycbuqeebjddmrspa.supabase.co/storage/v1/object/sign/betanor-employment-contracts/'||final_path||'?token=';
  if p_final_pdf_download_url is null or left(p_final_pdf_download_url,char_length(expected_url_prefix))<>expected_url_prefix
    or p_final_pdf_download_url !~ '[?]token=[A-Za-z0-9._~-]+(&download=[^&#]*)?$'
    or p_download_url_expires_at<=now() or p_download_url_expires_at>now()+interval '31 days' then
    raise exception 'A short-lived download link for this agreement is required.' using errcode='22023';
  end if;
  update public.employment_contract_signing_requests set
    final_pdf_hash=p_final_pdf_hash,
    final_pdf_download_url=p_final_pdf_download_url,
    final_pdf_download_expires_at=p_download_url_expires_at,
    expires_at=p_download_url_expires_at,
    updated_at=now()
  where id=request.id;
  insert into public.employment_contract_signature_events(
    workspace_id,contract_id,request_id,actor_kind,action,actor_profile_id,signer_name,signer_email,
    signature_method,consent_text,document_hash
  ) values(request.workspace_id,request.contract_id,request.id,'company',request.company_action,request.company_actor,
    request.company_signer_name,request.company_note,
    case when request.company_action='sign' then 'authenticated_betanor_electronic_signature' else 'authenticated_betanor_electronic_approval' end,
    request.company_consent,p_final_pdf_hash);
  update public.employment_contracts set workflow_status='signed',status='approved',signed_by=request.company_actor,
    signed_at=request.company_signed_at,signature_method='employee_email_link_and_company_'||request.company_action,
    signature_note='Employee accepted electronically; company action: '||request.company_action,
    signed_document_path=final_path,signed_document_hash=p_final_pdf_hash,updated_by=request.company_actor,updated_at=now()
  where id=agreement.id returning * into agreement;
  update public.employment_contract_signing_requests set status='completed',updated_at=now() where id=request.id;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(agreement.workspace_id,request.company_actor,'employment_contract',agreement.id,'employment_contract.company_execution_completed',
      jsonb_build_object('request_id',request.id,'action',request.company_action,'employee_signed_at',request.employee_signed_at,
        'company_signed_at',request.company_signed_at,'final_pdf_hash',p_final_pdf_hash));
  return jsonb_build_object('agreement',private.employment_contract_json(agreement),'signing_request_id',request.id,
    'signed_document_path',final_path,'signed_document_hash',p_final_pdf_hash,'public_download_expires_at',p_download_url_expires_at);
end;
$$;

revoke all on function public.complete_employment_contract_company_execution(uuid,uuid,text,text,timestamptz) from public,anon;
grant execute on function public.complete_employment_contract_company_execution(uuid,uuid,text,text,timestamptz) to authenticated;
