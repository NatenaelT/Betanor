-- Email-link employee acceptance followed by an authenticated Betanor signer.
-- Raw bearer tokens never enter Postgres; only SHA-256 token hashes are stored.

alter table public.employment_contracts
  add column if not exists signed_document_hash text;

create table if not exists public.employment_contract_signing_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contract_id uuid not null references public.employment_contracts(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'sending' check (status in ('sending','pending','employee_signed','finalizing','completed','failed','revoked')),
  expires_at timestamptz,
  sent_at timestamptz,
  sent_by uuid references public.profiles(id) on delete set null,
  email_message_id uuid references public.email_messages(id) on delete set null,
  employee_name text not null,
  employee_email text not null,
  agreement_snapshot jsonb not null check (jsonb_typeof(agreement_snapshot)='object'),
  employee_snapshot jsonb not null check (jsonb_typeof(employee_snapshot)='object'),
  signatory_snapshot jsonb,
  workspace_snapshot jsonb not null check (jsonb_typeof(workspace_snapshot)='object'),
  draft_pdf_hash text not null check (draft_pdf_hash ~ '^[0-9a-f]{64}$'),
  employee_typed_name text,
  employee_consent text,
  employee_signed_at timestamptz,
  company_action text check (company_action is null or company_action in ('sign','approve')),
  company_actor uuid references public.profiles(id) on delete set null,
  company_signer_name text,
  company_signer_title text,
  company_consent text,
  company_signed_at timestamptz,
  company_note text,
  final_pdf_path text,
  final_pdf_hash text check (final_pdf_hash is null or final_pdf_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((employee_signed_at is null) = (employee_typed_name is null)),
  check ((company_signed_at is null) = (company_actor is null))
);
create index if not exists employment_contract_signing_contract_idx
  on public.employment_contract_signing_requests(contract_id, created_at desc);
create index if not exists employment_contract_signing_employee_idx
  on public.employment_contract_signing_requests(employee_id, status, created_at desc);
alter table public.employment_contract_signing_requests enable row level security;
revoke all on public.employment_contract_signing_requests from public, anon, authenticated;

create table if not exists public.employment_contract_signature_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contract_id uuid not null references public.employment_contracts(id) on delete cascade,
  request_id uuid not null references public.employment_contract_signing_requests(id) on delete restrict,
  actor_kind text not null check (actor_kind in ('employee','company')),
  action text not null check (action in ('accepted','signed','approved')),
  actor_profile_id uuid references public.profiles(id) on delete set null,
  signer_name text not null,
  signer_email text,
  signature_method text not null,
  consent_text text not null,
  document_hash text not null check (document_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz not null default now(),
  unique (request_id, actor_kind)
);
create index if not exists employment_contract_signature_events_contract_idx
  on public.employment_contract_signature_events(contract_id, occurred_at);
alter table public.employment_contract_signature_events enable row level security;
revoke all on public.employment_contract_signature_events from public, anon, authenticated;

create or replace function private.reject_employment_signature_event_mutation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Employment signature events are immutable.' using errcode='42501';
end;
$$;
revoke all on function private.reject_employment_signature_event_mutation() from public, anon, authenticated;
drop trigger if exists employment_signature_event_immutable on public.employment_contract_signature_events;
create trigger employment_signature_event_immutable before update or delete on public.employment_contract_signature_events
  for each row execute function private.reject_employment_signature_event_mutation();

create or replace function private.require_employee_acceptance_before_contract_signature()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.workflow_status='signed' and old.workflow_status<>'signed' and not exists (
    select 1 from public.employment_contract_signing_requests request
    where request.contract_id=new.id and request.status='finalizing'
      and request.employee_signed_at is not null
      and request.company_actor=auth.uid()
      and request.company_action in ('sign','approve')
      and request.final_pdf_path=new.signed_document_path
      and request.final_pdf_hash is not null
  ) then
    raise exception 'Employee acceptance and authorized company execution are required before signing this agreement.' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function private.require_employee_acceptance_before_contract_signature() from public, anon, authenticated;
drop trigger if exists require_employee_acceptance_before_contract_signature on public.employment_contracts;
create trigger require_employee_acceptance_before_contract_signature before update of workflow_status on public.employment_contracts
  for each row execute function private.require_employee_acceptance_before_contract_signature();

create or replace function public.create_employment_contract_signing_request(
  p_contract_id uuid,p_token_hash text,p_agreement_snapshot jsonb,p_employee_snapshot jsonb,
  p_signatory_snapshot jsonb,p_workspace_snapshot jsonb,p_draft_pdf_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; employee public.employees%rowtype; request_id uuid;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id for update;
  if agreement.id is null or agreement.workflow_status<>'published'
    or not private.has_permission('employment.contract.publish',agreement.workspace_id)
    or not private.has_permission('email.send',agreement.workspace_id) then
    raise exception 'Published agreement and email-sending permission are required.' using errcode='42501';
  end if;
  select * into employee from public.employees where id=agreement.employee_id;
  if employee.id is null or nullif(trim(employee.work_email),'') is null then
    raise exception 'The employee needs a valid work email before the agreement can be shared.' using errcode='22023';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' or p_draft_pdf_hash !~ '^[0-9a-f]{64}$'
    or p_agreement_snapshot->>'id' is distinct from agreement.id::text
    or p_employee_snapshot->>'id' is distinct from employee.id::text
    or p_workspace_snapshot->>'id' is distinct from agreement.workspace_id::text then
    raise exception 'Agreement signature snapshot is invalid.' using errcode='22023';
  end if;
  if exists(select 1 from public.employment_contract_signing_requests where contract_id=agreement.id and status in ('employee_signed','finalizing','completed')) then
    raise exception 'This agreement already has an employee signature or finalization in progress.' using errcode='22023';
  end if;
  update public.employment_contract_signing_requests set status='revoked',updated_at=now()
    where contract_id=agreement.id and status in ('sending','pending','failed');
  insert into public.employment_contract_signing_requests(
    workspace_id,contract_id,employee_id,token_hash,status,sent_by,employee_name,employee_email,
    agreement_snapshot,employee_snapshot,signatory_snapshot,workspace_snapshot,draft_pdf_hash
  ) values (
    agreement.workspace_id,agreement.id,employee.id,p_token_hash,'sending',auth.uid(),
    concat_ws(' ',employee.first_name,employee.last_name),lower(trim(employee.work_email)),
    p_agreement_snapshot,p_employee_snapshot,p_signatory_snapshot,p_workspace_snapshot,p_draft_pdf_hash
  ) returning id into request_id;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(agreement.workspace_id,auth.uid(),'employment_contract',agreement.id,'employment_contract.signature_invited',
      jsonb_build_object('request_id',request_id,'employee_id',employee.id,'employee_email',lower(trim(employee.work_email))));
  return jsonb_build_object('id',request_id,'status','sending','employee_email',lower(trim(employee.work_email)));
end;
$$;

create or replace function public.finish_employment_contract_signing_invitation(
  p_request_id uuid,p_sent boolean,p_email_message_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare request public.employment_contract_signing_requests%rowtype;
begin
  select * into request from public.employment_contract_signing_requests where id=p_request_id for update;
  if request.id is null or request.sent_by<>auth.uid()
    or not private.has_permission('employment.contract.publish',request.workspace_id)
    or not private.has_permission('email.send',request.workspace_id)
    or request.status<>'sending' then
    raise exception 'This signing invitation cannot be updated by this user.' using errcode='42501';
  end if;
  update public.employment_contract_signing_requests set
    status=case when p_sent then 'pending' else 'failed' end,
    email_message_id=p_email_message_id,
    sent_at=case when p_sent then now() else null end,
    expires_at=case when p_sent then now()+interval '7 days' else null end,
    updated_at=now()
  where id=request.id returning * into request;
  return jsonb_build_object('id',request.id,'status',request.status,'sent_at',request.sent_at,'expires_at',request.expires_at);
end;
$$;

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
  if request.status='employee_signed' or request.status='finalizing' then return jsonb_build_object('status','employee_signed'); end if;
  if request.status='completed' then return jsonb_build_object('status','completed'); end if;
  if request.status='revoked' then return jsonb_build_object('status','revoked'); end if;
  return jsonb_build_object('status','invalid');
end;
$$;

create or replace function public.accept_employment_contract_with_email_link(
  p_token_hash text,p_typed_name text,p_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare request public.employment_contract_signing_requests%rowtype; agreement public.employment_contracts%rowtype;
  clean_name text; expected_name text; consent_text constant text := 'I agree to sign this employment agreement electronically using the secure link sent to my email address.';
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or not coalesce(p_consent,false)
    or char_length(trim(coalesce(p_typed_name,'')))<2 or char_length(trim(coalesce(p_typed_name,'')))>160 then
    raise exception 'Review the agreement, enter your full name, and accept the electronic-signature consent.' using errcode='22023';
  end if;
  select * into request from public.employment_contract_signing_requests where token_hash=p_token_hash for update;
  if request.id is null or request.status<>'pending' or request.expires_at<=now() then
    raise exception 'This signing link is invalid, expired, or already used. Ask Betanor to send a new link.' using errcode='22023';
  end if;
  select * into agreement from public.employment_contracts where id=request.contract_id for update;
  if agreement.id is null or agreement.workflow_status<>'published' then
    raise exception 'This agreement is no longer available for acceptance.' using errcode='22023';
  end if;
  clean_name := lower(regexp_replace(trim(p_typed_name),'\s+',' ','g'));
  expected_name := lower(regexp_replace(trim(request.employee_name),'\s+',' ','g'));
  if clean_name is distinct from expected_name then
    raise exception 'Enter your full name exactly as it appears on the agreement.' using errcode='22023';
  end if;
  insert into public.employment_contract_signature_events(
    workspace_id,contract_id,request_id,actor_kind,action,signer_name,signer_email,
    signature_method,consent_text,document_hash
  ) values(request.workspace_id,request.contract_id,request.id,'employee','accepted',trim(p_typed_name),request.employee_email,
    'single_use_email_link_typed_name',consent_text,request.draft_pdf_hash);
  update public.employment_contract_signing_requests set status='employee_signed',employee_typed_name=trim(p_typed_name),
    employee_consent=consent_text,employee_signed_at=now(),updated_at=now() where id=request.id;
  insert into public.audit_events(workspace_id,entity_type,entity_id,action,payload)
    values(request.workspace_id,'employment_contract',request.contract_id,'employment_contract.employee_accepted',
      jsonb_build_object('request_id',request.id,'employee_id',request.employee_id,'document_hash',request.draft_pdf_hash));
  if agreement.published_by is not null then
    insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
      values(agreement.published_by,'EMPLOYMENT_AGREEMENT_EMPLOYEE_SIGNED','Employee accepted an employment agreement',
        request.employee_name||' accepted '||agreement.contract_number||'. It is ready for authorized company signature or approval.',
        'employment_contract',agreement.id);
  end if;
  return jsonb_build_object('status','employee_signed','signed_at',now());
end;
$$;

create or replace function public.get_employment_contract_signing_status(p_contract_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; request public.employment_contract_signing_requests%rowtype;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id;
  if agreement.id is null then raise exception 'Employment agreement not found.' using errcode='P0002'; end if;
  if not (private.owns_employee(agreement.employee_id)
    or private.has_permission('employment.contract.read_all',agreement.workspace_id)
    or private.has_permission('employment.contract.manage',agreement.workspace_id)
    or private.has_permission('employment.contract.publish',agreement.workspace_id)
    or private.has_permission('employment.contract.sign',agreement.workspace_id)
    or private.has_permission('employment.contract.approve',agreement.workspace_id)
    or private.has_permission('hr.read',agreement.workspace_id)
    or private.has_permission('hr.manage',agreement.workspace_id)) then
    raise exception 'Employment agreement access is required.' using errcode='42501';
  end if;
  select * into request from public.employment_contract_signing_requests where contract_id=agreement.id order by created_at desc limit 1;
  if request.id is null then return jsonb_build_object('status','not_sent'); end if;
  return jsonb_build_object('id',request.id,'status',case when request.status='pending' and request.expires_at<=now() then 'expired' else request.status end,
    'employee_email',request.employee_email,'employee_name',request.employee_name,'sent_at',request.sent_at,'expires_at',request.expires_at,
    'employee_signed_at',request.employee_signed_at,'employee_typed_name',request.employee_typed_name,
    'company_action',request.company_action,'company_actor',request.company_actor,'company_signer_name',request.company_signer_name,
    'company_signer_title',request.company_signer_title,'company_signed_at',request.company_signed_at,
    'final_pdf_hash',request.final_pdf_hash,'final_pdf_path',request.final_pdf_path);
end;
$$;

create or replace function public.prepare_employment_contract_company_execution(
  p_contract_id uuid,p_action text,p_typed_name text,p_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; request public.employment_contract_signing_requests%rowtype;
  actor_name text; actor_email text; actor_title text; consent_text constant text := 'I confirm that I am authorized to execute or approve this employment agreement for Betanor.';
begin
  select * into agreement from public.employment_contracts where id=p_contract_id for update;
  if agreement.id is null or agreement.workflow_status<>'published' then raise exception 'Only a published agreement can be finalized.' using errcode='22023'; end if;
  if p_action not in ('sign','approve') or not coalesce(p_consent,false) then raise exception 'Choose an authorized company action and confirm it.' using errcode='22023'; end if;
  if (p_action='sign' and not private.has_permission('employment.contract.sign',agreement.workspace_id))
    or (p_action='approve' and not private.has_permission('employment.contract.approve',agreement.workspace_id)) then
    raise exception 'The matching employment signature or approval permission is required.' using errcode='42501';
  end if;
  select * into request from public.employment_contract_signing_requests where contract_id=agreement.id and status in ('employee_signed','finalizing') order by created_at desc limit 1 for update;
  if request.id is null or request.employee_signed_at is null then raise exception 'The employee must accept the agreement before company execution.' using errcode='22023'; end if;
  select nullif(trim(profile.full_name),''),nullif(trim(auth.jwt()->>'email'),'') into actor_name,actor_email
    from public.profiles profile where profile.id=auth.uid();
  if actor_name is null then raise exception 'Add your full name to your Betanor profile before signing.' using errcode='22023'; end if;
  if lower(regexp_replace(trim(coalesce(p_typed_name,'')),'\s+',' ','g'))<>lower(regexp_replace(actor_name,'\s+',' ','g')) then
    raise exception 'Enter the name on your Betanor profile to confirm company execution.' using errcode='22023';
  end if;
  select position.title into actor_title from public.employees employee
    left join public.positions position on position.id=employee.position_id
    where employee.profile_id=auth.uid() and employee.workspace_id=agreement.workspace_id limit 1;
  if request.status='finalizing' then
    if request.company_actor<>auth.uid() or request.company_action<>p_action or request.company_signer_name<>actor_name then
      raise exception 'This agreement finalization was started by another authorized signer.' using errcode='42501';
    end if;
  else
    update public.employment_contract_signing_requests set status='finalizing',company_action=p_action,company_actor=auth.uid(),
      company_signer_name=actor_name,company_signer_title=coalesce(actor_title,'Authorized Betanor Signatory'),
      company_consent=consent_text,company_signed_at=now(),company_note=trim(coalesce(actor_email,'')),
      final_pdf_path=workspace_id::text||'/'||contract_id::text||'/executed-'||id::text||'.pdf',updated_at=now()
      where id=request.id returning * into request;
  end if;
  return jsonb_build_object('id',request.id,'workspace_id',request.workspace_id,'contract_id',request.contract_id,
    'status',request.status,'agreement',request.agreement_snapshot,'employee',request.employee_snapshot,'signatory',request.signatory_snapshot,'workspace',request.workspace_snapshot,
    'employee_name',request.employee_name,'employee_email',request.employee_email,'employee_signed_at',request.employee_signed_at,
    'employee_typed_name',request.employee_typed_name,'company_action',request.company_action,'company_signer_name',request.company_signer_name,
    'company_signer_title',request.company_signer_title,'company_signed_at',request.company_signed_at,'company_consent',request.company_consent,
    'final_pdf_path',request.final_pdf_path,'final_pdf_hash',request.final_pdf_hash,'draft_pdf_hash',request.draft_pdf_hash);
end;
$$;

create or replace function public.complete_employment_contract_company_execution(
  p_contract_id uuid,p_request_id uuid,p_final_pdf_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; request public.employment_contract_signing_requests%rowtype;
  final_path text;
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
  if request.final_pdf_path<>final_path or not exists(select 1 from storage.objects where bucket_id='betanor-employment-contracts' and name=final_path) then
    raise exception 'The final branded agreement PDF must be saved in private storage first.' using errcode='22023';
  end if;
  update public.employment_contract_signing_requests set final_pdf_hash=p_final_pdf_hash,updated_at=now() where id=request.id;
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
    'signed_document_path',final_path,'signed_document_hash',p_final_pdf_hash);
end;
$$;

revoke all on function public.create_employment_contract_signing_request(uuid,text,jsonb,jsonb,jsonb,jsonb,text) from public,anon;
revoke all on function public.finish_employment_contract_signing_invitation(uuid,boolean,uuid) from public,anon;
revoke all on function public.prepare_employment_contract_company_execution(uuid,text,text,boolean) from public,anon;
revoke all on function public.complete_employment_contract_company_execution(uuid,uuid,text) from public,anon;
revoke all on function public.get_employment_contract_signing_status(uuid) from public,anon;
revoke all on function public.get_employment_contract_signing_request(text) from public;
revoke all on function public.accept_employment_contract_with_email_link(text,text,boolean) from public;
grant execute on function public.create_employment_contract_signing_request(uuid,text,jsonb,jsonb,jsonb,jsonb,text) to authenticated;
grant execute on function public.finish_employment_contract_signing_invitation(uuid,boolean,uuid) to authenticated;
grant execute on function public.prepare_employment_contract_company_execution(uuid,text,text,boolean) to authenticated;
grant execute on function public.complete_employment_contract_company_execution(uuid,uuid,text) to authenticated;
grant execute on function public.get_employment_contract_signing_status(uuid) to authenticated;
grant execute on function public.get_employment_contract_signing_request(text) to anon,authenticated;
grant execute on function public.accept_employment_contract_with_email_link(text,text,boolean) to anon,authenticated;

-- The previous signature RPC and generic status transition are no longer a
-- valid way to finalize a new agreement. The trigger above also protects calls
-- made by clients that bypass the application UI.
revoke all on function public.record_employment_contract_signature(uuid,text,text) from public,anon,authenticated;

-- The only authenticated upload to signed.pdf is by the authorized company
-- actor after the employee has accepted and finalization has been prepared.
drop policy if exists "employment agreement private files upload" on storage.objects;
create policy "employment agreement private files upload" on storage.objects for insert to authenticated
  with check (bucket_id='betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text=(storage.foldername(objects.name))[1]
      and agreement.id::text=(storage.foldername(objects.name))[2]
      and (
        (objects.name like agreement.workspace_id::text||'/'||agreement.id::text||'/executed-%.pdf'
          and agreement.workflow_status='published'
          and exists(select 1 from public.employment_contract_signing_requests request
            where request.contract_id=agreement.id and request.status='finalizing'
              and request.company_actor=auth.uid() and request.final_pdf_path=objects.name))
        or (objects.name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
          and objects.name not like agreement.workspace_id::text||'/'||agreement.id::text||'/executed-%.pdf'
          and agreement.workflow_status in ('draft','approved','published')
          and (private.has_permission('employment.contract.manage',agreement.workspace_id)
            or private.has_permission('hr.manage',agreement.workspace_id)))
      )
  ));

drop policy if exists "employment agreement private files update" on storage.objects;
create policy "employment agreement private files update" on storage.objects for update to authenticated
  using (bucket_id='betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text=(storage.foldername(objects.name))[1]
      and agreement.id::text=(storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft','approved','published')
      and objects.name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and not exists(select 1 from public.employment_contract_signing_requests request
        where request.contract_id=agreement.id and request.final_pdf_path=objects.name and request.status in ('finalizing','completed'))
      and private.has_permission('employment.contract.manage',agreement.workspace_id)
  )) with check (bucket_id='betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text=(storage.foldername(objects.name))[1]
      and agreement.id::text=(storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft','approved','published')
      and objects.name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and not exists(select 1 from public.employment_contract_signing_requests request
        where request.contract_id=agreement.id and request.final_pdf_path=objects.name and request.status in ('finalizing','completed'))
      and private.has_permission('employment.contract.manage',agreement.workspace_id)
  ));

drop policy if exists "employment agreement private files delete" on storage.objects;
create policy "employment agreement private files delete" on storage.objects for delete to authenticated
  using (bucket_id='betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text=(storage.foldername(objects.name))[1]
      and agreement.id::text=(storage.foldername(objects.name))[2]
      and agreement.workflow_status in ('draft','approved','published')
      and objects.name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and not exists(select 1 from public.employment_contract_signing_requests request
        where request.contract_id=agreement.id and request.final_pdf_path=objects.name and request.status in ('finalizing','completed'))
      and private.has_permission('employment.contract.manage',agreement.workspace_id)
  ));

grant select (signed_document_hash) on public.employment_contracts to authenticated;
