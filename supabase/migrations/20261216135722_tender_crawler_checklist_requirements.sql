-- Read nested crawler objects when building the checklist after a GO decision.
-- The registration form stores the original crawler envelope intact, which may
-- wrap the tender record under `tender` or `record`.
create or replace function private.add_tender_requirements_on_go(p_tender public.tenders)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  item_title text;
  item_category text;
  item_mandatory boolean;
  source_requirements jsonb;
begin
  if exists (select 1 from public.tender_requirements requirement where requirement.tender_id = p_tender.id) then
    return;
  end if;

  source_requirements := case
    when jsonb_typeof(p_tender.source_data -> 'requirements') = 'array' then p_tender.source_data -> 'requirements'
    when jsonb_typeof(p_tender.source_data -> 'required_documents') = 'array' then p_tender.source_data -> 'required_documents'
    when jsonb_typeof(p_tender.source_data #> '{tender,requirements}') = 'array' then p_tender.source_data #> '{tender,requirements}'
    when jsonb_typeof(p_tender.source_data #> '{tender,required_documents}') = 'array' then p_tender.source_data #> '{tender,required_documents}'
    when jsonb_typeof(p_tender.source_data #> '{record,requirements}') = 'array' then p_tender.source_data #> '{record,requirements}'
    when jsonb_typeof(p_tender.source_data #> '{record,required_documents}') = 'array' then p_tender.source_data #> '{record,required_documents}'
    else '[]'::jsonb
  end;

  for item in select value from jsonb_array_elements(source_requirements)
  loop
    item_title := case when jsonb_typeof(item) = 'string' then item #>> '{}' else coalesce(item ->> 'title', item ->> 'name', item ->> 'requirement') end;
    item_title := left(trim(coalesce(item_title, '')), 240);
    if item_title = '' then continue; end if;
    item_category := left(coalesce(item ->> 'category', 'Other'), 80);
    item_mandatory := case
      when jsonb_typeof(item -> 'is_mandatory') = 'boolean' then (item ->> 'is_mandatory')::boolean
      when jsonb_typeof(item -> 'mandatory') = 'boolean' then (item ->> 'mandatory')::boolean
      else true
    end;
    insert into public.tender_requirements(tender_id, title, description, category, is_mandatory)
    values (p_tender.id, item_title, nullif(left(coalesce(item ->> 'description', ''), 2000), ''), item_category, item_mandatory);
  end loop;

  if not exists (select 1 from public.tender_requirements where tender_id = p_tender.id) then
    insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
    values
      (p_tender.id, 'Technical proposal prepared and reviewed', nullif(left(coalesce(p_tender.description, ''), 2000), ''), 'Technical', true, 10),
      (p_tender.id, 'Financial proposal and costing prepared', nullif(left(coalesce(p_tender.payment_terms, ''), 2000), ''), 'Financial', true, 20);

    if nullif(trim(coalesce(p_tender.eligibility_requirements, '')), '') is not null then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Eligibility criteria and credentials verified', left(p_tender.eligibility_requirements, 2000), 'Licences & Registrations', true, 30);
    end if;
    if nullif(trim(coalesce(p_tender.submission_method, p_tender.submission_location, '')), '') is not null then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Submission instructions confirmed', concat_ws(' · ', p_tender.submission_method, p_tender.submission_location), 'Submission', true, 40);
    end if;
    if p_tender.bid_security_required is true then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'CPO / bid security prepared', case when p_tender.bid_security_amount is not null then format('%s %s', p_tender.currency_code, p_tender.bid_security_amount) end, 'Security & Guarantees', true, 50);
    end if;
    if p_tender.performance_security_required is true then
      insert into public.tender_requirements(tender_id, title, description, category, is_mandatory, sort_order)
      values (p_tender.id, 'Performance security requirement reviewed', null, 'Security & Guarantees', true, 60);
    end if;
  end if;
end;
$$;
revoke all on function private.add_tender_requirements_on_go(public.tenders) from public, anon, authenticated;
