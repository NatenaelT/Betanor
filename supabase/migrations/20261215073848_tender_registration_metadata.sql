-- Additive registration metadata for the existing tender workflow.
-- Existing tender identifiers, relationships, status transitions, and RLS remain unchanged.
alter table public.tenders
  add column if not exists source_type text not null default 'MANUAL',
  add column if not exists source_name text,
  add column if not exists source_url text,
  add column if not exists source_record_id text,
  add column if not exists source_data jsonb not null default '{}'::jsonb,
  add column if not exists category text not null default 'Other',
  add column if not exists procurement_method text,
  add column if not exists procurement_region text,
  add column if not exists contract_duration text,
  add column if not exists eligibility_requirements text,
  add column if not exists clarification_deadline timestamptz,
  add column if not exists pre_bid_meeting_at timestamptz,
  add column if not exists opening_date timestamptz,
  add column if not exists bid_security_required boolean,
  add column if not exists bid_security_amount numeric(16,2),
  add column if not exists performance_security_required boolean,
  add column if not exists bid_validity_days integer,
  add column if not exists payment_terms text,
  add column if not exists submission_method text,
  add column if not exists submission_location text,
  add column if not exists submission_contact text,
  add column if not exists submission_copies integer,
  add column if not exists ai_compatibility_score numeric(5,2),
  add column if not exists ai_assessment jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenders_source_type_check') then
    alter table public.tenders add constraint tenders_source_type_check
      check (source_type in ('MANUAL', 'CRAWLED'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenders_source_data_object_check') then
    alter table public.tenders add constraint tenders_source_data_object_check
      check (jsonb_typeof(source_data) = 'object');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenders_ai_score_range_check') then
    alter table public.tenders add constraint tenders_ai_score_range_check
      check (ai_compatibility_score is null or (ai_compatibility_score >= 0 and ai_compatibility_score <= 100));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenders_financial_registration_values_check') then
    alter table public.tenders add constraint tenders_financial_registration_values_check
      check ((bid_security_amount is null or bid_security_amount >= 0)
        and (bid_validity_days is null or bid_validity_days > 0)
        and (submission_copies is null or submission_copies > 0));
  end if;
end $$;

create index if not exists tenders_workspace_category_deadline_idx
  on public.tenders(workspace_id, category, submission_deadline);
create index if not exists tenders_workspace_source_idx
  on public.tenders(workspace_id, source_type, created_at desc);
create index if not exists tenders_workspace_ai_score_idx
  on public.tenders(workspace_id, ai_compatibility_score desc)
  where ai_compatibility_score is not null;
create unique index if not exists tenders_crawled_source_record_uidx
  on public.tenders(workspace_id, lower(coalesce(source_name, '')), source_record_id)
  where source_type = 'CRAWLED' and source_record_id is not null;
create unique index if not exists tenders_registration_identity_uidx
  on public.tenders(workspace_id, lower(btrim(title)), lower(btrim(coalesce(procuring_organization, ''))), submission_deadline)
  where submission_deadline is not null;
