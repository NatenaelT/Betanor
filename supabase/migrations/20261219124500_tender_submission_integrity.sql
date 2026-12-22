-- The first RPC draft accepted a caller-provided hash. Replace it with a
-- database-computed SHA-256 and lock the source rows during finalization.
drop function if exists public.finalize_tender_submission(uuid, text, text, text, text, text, text, uuid, jsonb, text);

create function public.finalize_tender_submission(
  p_tender_id uuid,
  p_submission_method text,
  p_portal_or_location text,
  p_confirmation_number text,
  p_technical_proposal_version text,
  p_financial_proposal_version text,
  p_guarantee_reference text,
  p_email_message_id uuid,
  p_snapshot jsonb
)
returns public.tender_submissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  tender_row public.tenders%rowtype;
  submission_row public.tender_submissions%rowtype;
  expected_offers jsonb;
  selected_document_id uuid;
  snapshot_hash text;
begin
  if current_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if p_submission_method is null or p_submission_method not in ('Email', 'Physical delivery', 'External portal') then
    raise exception 'Choose a valid submission method.' using errcode = '22023';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or coalesce(jsonb_typeof(p_snapshot->'selected_document_ids'), '') <> 'array' then
    raise exception 'The immutable submission snapshot is invalid.' using errcode = '22023';
  end if;

  select * into tender_row from public.tenders where id = p_tender_id for update;
  if not found then raise exception 'Tender not found.' using errcode = 'P0002'; end if;
  if not (select private.has_permission('tender.submit', tender_row.workspace_id)) then
    raise exception 'Tender submission permission is required.' using errcode = '42501';
  end if;
  if tender_row.archived_at is not null or tender_row.decision_status is distinct from 'GO'
    or tender_row.status in ('DRAFT', 'GO_NO_GO', 'SUBMITTED', 'UNDER_EVALUATION', 'AWARDED', 'LOST', 'CANCELLED') then
    raise exception 'Only an active GO tender can be submitted.' using errcode = '55000';
  end if;
  if exists (select 1 from public.tender_submissions where tender_id = p_tender_id) then
    raise exception 'This tender already has a final submission.' using errcode = '23505';
  end if;

  perform 1 from public.tender_offers where tender_id = p_tender_id order by offer_type for update;
  if exists (select 1 from public.tender_offers where tender_id = p_tender_id and status <> 'APPROVED') then
    raise exception 'Every saved technical or financial offer must be approved before final submission.' using errcode = '55000';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'offer_type', offer_type, 'version', version,
      'status', status, 'title', title, 'content', content
    ) order by offer_type), '[]'::jsonb)
    into expected_offers from public.tender_offers where tender_id = p_tender_id;
  if p_snapshot->'offers' is distinct from expected_offers then
    raise exception 'Offer contents changed, or financial access is missing. Refresh the tender and try again.' using errcode = '40001';
  end if;

  perform 1 from public.tender_requirements where tender_id = p_tender_id order by id for update;
  for selected_document_id in
    select value::uuid from jsonb_array_elements_text(p_snapshot->'selected_document_ids') as selected(value)
  loop
    if not exists (
      select 1 from public.tender_requirements requirement
      where requirement.tender_id = p_tender_id and requirement.id = selected_document_id
        and requirement.attachment_path is not null
    ) then
      raise exception 'A selected supporting file is no longer available.' using errcode = '40001';
    end if;
  end loop;
  if exists (select 1 from public.tender_requirements requirement
      where requirement.tender_id = p_tender_id and requirement.is_mandatory and not requirement.is_complete) then
    raise exception 'Complete all mandatory tender checklist items before submission.' using errcode = '55000';
  end if;

  snapshot_hash := encode(extensions.digest(convert_to(p_snapshot::text, 'UTF8'), 'sha256'), 'hex');
  insert into public.tender_submissions(
    tender_id, submitted_by, submission_method, portal_or_location,
    confirmation_number, technical_proposal_version, financial_proposal_version,
    guarantee_reference, email_message_id, snapshot, content_hash
  ) values (
    p_tender_id, current_user_id, p_submission_method,
    nullif(left(trim(coalesce(p_portal_or_location, '')), 1000), ''),
    nullif(left(trim(coalesce(p_confirmation_number, '')), 240), ''),
    nullif(left(trim(coalesce(p_technical_proposal_version, '')), 80), ''),
    nullif(left(trim(coalesce(p_financial_proposal_version, '')), 80), ''),
    nullif(left(trim(coalesce(p_guarantee_reference, '')), 240), ''),
    p_email_message_id, p_snapshot, snapshot_hash
  ) returning * into submission_row;
  update public.tenders set status = 'SUBMITTED', updated_at = now() where id = p_tender_id;
  return submission_row;
end;
$$;

revoke all on function public.finalize_tender_submission(uuid, text, text, text, text, text, text, uuid, jsonb) from public, anon;
grant execute on function public.finalize_tender_submission(uuid, text, text, text, text, text, text, uuid, jsonb) to authenticated;
