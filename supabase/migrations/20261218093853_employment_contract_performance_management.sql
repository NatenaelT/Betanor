-- Employment agreements and staff performance use the existing employees,
-- tasks, KPIs, payslips, notifications, and audit_events domains.

create table if not exists public.employment_contract_number_sequences (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period_year integer not null check (period_year between 2000 and 9999),
  department_code text not null default 'HR',
  last_value bigint not null default 0 check (last_value >= 0),
  primary key (workspace_id, period_year, department_code)
);
alter table public.employment_contract_number_sequences enable row level security;
revoke all on public.employment_contract_number_sequences from anon,authenticated;

alter table public.employment_contracts
  add column if not exists workspace_id uuid references public.workspaces(id) on delete cascade,
  add column if not exists workflow_status text not null default 'draft',
  add column if not exists contract_date date not null default current_date,
  add column if not exists employment_type text not null default 'full_time',
  add column if not exists work_arrangement text not null default 'onsite',
  add column if not exists work_location text,
  add column if not exists weekly_hours numeric(5,2) not null default 40,
  add column if not exists probation_starts_on date,
  add column if not exists probation_ends_on date,
  add column if not exists scope_of_work text,
  add column if not exists responsibilities text,
  add column if not exists benefits jsonb not null default '[]'::jsonb,
  add column if not exists special_terms text,
  add column if not exists notice_period_days integer,
  add column if not exists payment_frequency text not null default 'monthly',
  add column if not exists pension_eligible boolean not null default true,
  add column if not exists signatory_employee_id uuid references public.employees(id) on delete set null,
  add column if not exists approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists published_by uuid references public.profiles(id) on delete set null,
  add column if not exists published_at timestamptz,
  add column if not exists signed_by uuid references public.profiles(id) on delete set null,
  add column if not exists signed_at timestamptz,
  add column if not exists signed_document_path text,
  add column if not exists generated_pdf_path text,
  add column if not exists generated_docx_path text,
  add column if not exists signature_method text,
  add column if not exists signature_note text,
  add column if not exists terminated_at timestamptz,
  add column if not exists termination_reason text,
  add column if not exists source_contract_id uuid references public.employment_contracts(id) on delete set null,
  add column if not exists updated_by uuid references public.profiles(id) on delete set null;

alter table public.employment_contracts
  add column if not exists duration_type text not null default 'permanent',
  add column if not exists compensation_model text not null default 'fixed_monthly',
  add column if not exists payment_terms text,
  add column if not exists confidentiality_terms text,
  add column if not exists intellectual_property_terms text,
  add column if not exists termination_conditions text,
  add column if not exists renewal_terms text;

update public.employment_contracts agreement
set workspace_id = employee.workspace_id,
    workflow_status = case
      when agreement.status = 'approved' then 'active'
      when agreement.status = 'submitted' or agreement.status = 'in_review' then 'in_review'
      when agreement.status = 'cancelled' then 'cancelled'
      else 'draft'
    end,
    employment_type = employee.employment_type,
    weekly_hours = coalesce(employee.work_hours_per_day * employee.work_days_per_week, 40)
from public.employees employee
where agreement.employee_id = employee.id and agreement.workspace_id is null;

update public.employment_contracts
set duration_type = case when ends_on is null then 'permanent' else 'fixed_term' end,
    compensation_model = case when salary_amount is null then 'mixed' else 'fixed_monthly' end,
    employment_type = case when employment_type in ('full_time','part_time','permanent','fixed_term','temporary','probationary','consultancy','freelance','commission_based','deliverable_based','project_based','internship','retainer','independent_contractor','service_agreement') then employment_type else 'full_time' end;

alter table public.employment_contracts alter column workspace_id set not null;
alter table public.employment_contracts drop constraint if exists employment_contracts_workflow_status_check;
alter table public.employment_contracts add constraint employment_contracts_workflow_status_check
  check (workflow_status in ('draft','in_review','approved','published','signed','active','suspended','expiring','renewed','completed','expired','terminated','archived','cancelled'));
alter table public.employment_contracts drop constraint if exists employment_contracts_work_arrangement_check;
alter table public.employment_contracts add constraint employment_contracts_work_arrangement_check
  check (work_arrangement in ('onsite','remote','hybrid'));
alter table public.employment_contracts drop constraint if exists employment_contracts_weekly_hours_check;
alter table public.employment_contracts add constraint employment_contracts_weekly_hours_check
  check (weekly_hours > 0 and weekly_hours <= 48);
alter table public.employment_contracts drop constraint if exists employment_contracts_notice_period_check;
alter table public.employment_contracts add constraint employment_contracts_notice_period_check
  check (notice_period_days is null or notice_period_days between 0 and 365);
alter table public.employment_contracts drop constraint if exists employment_contracts_dates_check;
alter table public.employment_contracts add constraint employment_contracts_dates_check
  check (ends_on is null or ends_on >= starts_on);
alter table public.employment_contracts drop constraint if exists employment_contracts_probation_check;
alter table public.employment_contracts add constraint employment_contracts_probation_check
  check (probation_ends_on is null or probation_starts_on is null or probation_ends_on >= probation_starts_on);
alter table public.employment_contracts drop constraint if exists employment_contracts_duration_type_check;
alter table public.employment_contracts add constraint employment_contracts_duration_type_check
  check (duration_type in ('permanent','fixed_term','temporary','project_based','deliverable_based','internship','consultancy','freelance','retainer','service_agreement'));
alter table public.employment_contracts drop constraint if exists employment_contracts_compensation_model_check;
alter table public.employment_contracts add constraint employment_contracts_compensation_model_check
  check (compensation_model in ('fixed_monthly','hourly','daily','weekly','commission_only','base_plus_commission','performance_bonus','deliverable_based','project_based','retainer','mixed'));
alter table public.employment_contracts drop constraint if exists employment_contracts_employment_type_check;
alter table public.employment_contracts add constraint employment_contracts_employment_type_check
  check (employment_type in ('full_time','part_time','permanent','fixed_term','temporary','probationary','consultancy','freelance','commission_based','deliverable_based','project_based','internship','retainer','independent_contractor','service_agreement'));
create unique index if not exists employment_contracts_workspace_number_uq
  on public.employment_contracts(workspace_id, contract_number);
create index if not exists employment_contracts_workspace_workflow_idx
  on public.employment_contracts(workspace_id, workflow_status, starts_on desc);
create index if not exists employment_contracts_employee_dates_idx
  on public.employment_contracts(employee_id, starts_on desc, ends_on);
create index if not exists employment_contracts_expiry_idx
  on public.employment_contracts(workspace_id, ends_on) where workflow_status in ('signed','active');

create table if not exists public.employment_contract_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  employment_type text not null default 'full_time',
  department_id uuid references public.departments(id) on delete set null,
  position_id uuid references public.positions(id) on delete set null,
  clauses jsonb not null default '[]'::jsonb,
  fields jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name),
  check (jsonb_typeof(clauses) = 'array'),
  check (jsonb_typeof(fields) = 'object')
);
alter table public.employment_contracts add column if not exists template_id uuid references public.employment_contract_templates(id) on delete set null;

-- Salary is a confidential column, not ordinary contract metadata. Supabase
-- table grants cannot express role-based column visibility, so direct reads
-- are removed below and approved reads go through these permission-checked
-- security-definer functions.
create or replace function private.employment_contract_json(p_agreement public.employment_contracts)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  result := to_jsonb(p_agreement);
  if not (private.owns_employee(p_agreement.employee_id)
    or private.has_permission('employment.compensation.read',p_agreement.workspace_id)
    or private.has_permission('employment.compensation.manage',p_agreement.workspace_id)
    or private.has_permission('payroll.manage',p_agreement.workspace_id)
    or private.has_permission('hr.manage',p_agreement.workspace_id)) then
    result := result - 'salary_amount';
  end if;
  return result;
end;
$$;
revoke all on function private.employment_contract_json(public.employment_contracts) from public,anon,authenticated;

create or replace function public.get_employment_compensation(p_employee_ids uuid[])
returns table(employee_id uuid,contract_id uuid,contract_number text,title text,workflow_status text,
  starts_on date,ends_on date,salary_amount numeric,currency_code text,employment_type text,
  duration_type text,compensation_model text,payment_frequency text,pension_eligible boolean)
language sql stable security definer set search_path = '' as $$
  select employee.id,agreement.id,agreement.contract_number,agreement.title,agreement.workflow_status,
    agreement.starts_on,agreement.ends_on,agreement.salary_amount,agreement.currency_code,
    agreement.employment_type,agreement.duration_type,agreement.compensation_model,
    agreement.payment_frequency,agreement.pension_eligible
  from public.employees employee
  join public.employment_contracts agreement on agreement.employee_id=employee.id and agreement.workspace_id=employee.workspace_id
  where employee.id=any(coalesce(p_employee_ids,array[]::uuid[]))
    and (private.owns_employee(employee.id)
      or private.has_permission('employment.compensation.read',employee.workspace_id)
      or private.has_permission('employment.compensation.manage',employee.workspace_id)
      or private.has_permission('payroll.manage',employee.workspace_id)
      or private.has_permission('hr.manage',employee.workspace_id));
$$;
revoke all on function public.get_employment_compensation(uuid[]) from public,anon;
grant execute on function public.get_employment_compensation(uuid[]) to authenticated;

insert into public.employment_contract_templates(workspace_id,name,employment_type,clauses,fields)
select workspace.id,'Standard employment agreement','full_time',
  '["Position and reporting line","Scope and responsibilities","Work schedule and location","Compensation and benefits","Probation and notice","Confidentiality and intellectual property","Health, safety, and applicable law"]'::jsonb,
  '{"currency_code":"ETB","payment_frequency":"monthly","work_arrangement":"onsite","pension_eligible":true}'::jsonb
from public.workspaces workspace
where not exists(select 1 from public.employment_contract_templates template where template.workspace_id=workspace.id and template.name='Standard employment agreement');
insert into public.employment_contract_templates(workspace_id,name,employment_type,clauses,fields)
select workspace.id,'Fixed-term employment agreement','fixed_term',
  '["Position and reporting line","Defined term and end date","Scope and responsibilities","Work schedule and location","Compensation and benefits","Confidentiality and intellectual property","Applicable law"]'::jsonb,
  '{"currency_code":"ETB","payment_frequency":"monthly","work_arrangement":"onsite","pension_eligible":true}'::jsonb
from public.workspaces workspace
where not exists(select 1 from public.employment_contract_templates template where template.workspace_id=workspace.id and template.name='Fixed-term employment agreement');
insert into public.employment_contract_templates(workspace_id,name,employment_type,clauses,fields)
select workspace.id,'Consultancy / service agreement','consultancy',
  '["Statement of work and measurable outputs","Milestones and acceptance criteria","Fees and approved expenses","Data confidentiality and intellectual property","Independent service arrangement","Term and termination","Applicable law"]'::jsonb,
  '{"currency_code":"ETB","payment_frequency":"monthly","work_arrangement":"remote","pension_eligible":false}'::jsonb
from public.workspaces workspace
where not exists(select 1 from public.employment_contract_templates template where template.workspace_id=workspace.id and template.name='Consultancy / service agreement');

create table if not exists public.employment_contract_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contract_id uuid not null references public.employment_contracts(id) on delete restrict,
  version_number integer not null,
  event_type text not null check (event_type in ('created','updated','submitted','approved','published','signed','activated','terminated','archived','restored')),
  snapshot jsonb not null,
  content_hash text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (contract_id, version_number)
);
create index if not exists employment_contract_versions_history_idx
  on public.employment_contract_versions(contract_id, version_number desc);

create table if not exists public.employment_contract_amendments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contract_id uuid not null references public.employment_contracts(id) on delete restrict,
  amendment_number text not null,
  effective_on date not null,
  amendment_type text not null check (amendment_type in ('compensation','role','department','scope','schedule','benefits','term','other')),
  reason text not null,
  proposed_changes jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected','signed','applied','cancelled')),
  requested_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  signed_by uuid references public.profiles(id) on delete set null,
  signed_at timestamptz,
  signed_document_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contract_id, amendment_number),
  check (jsonb_typeof(proposed_changes) = 'object')
);
create table if not exists public.employment_amendment_number_sequences (
  contract_id uuid not null references public.employment_contracts(id) on delete cascade,
  last_value bigint not null default 0 check (last_value >= 0),
  primary key (contract_id)
);
alter table public.employment_amendment_number_sequences enable row level security;
revoke all on public.employment_amendment_number_sequences from anon, authenticated;
create index if not exists employment_contract_amendments_effective_idx
  on public.employment_contract_amendments(workspace_id, effective_on desc, status);

create table if not exists public.employment_compensation_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  contract_id uuid references public.employment_contracts(id) on delete restrict,
  amendment_id uuid references public.employment_contract_amendments(id) on delete restrict,
  component_code text not null,
  label text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency_code text not null default 'ETB',
  frequency text not null default 'monthly' check (frequency in ('monthly','annual','one_time','per_unit')),
  effective_from date not null,
  effective_to date,
  taxable boolean not null default true,
  pensionable boolean not null default false,
  status text not null default 'draft' check (status in ('draft','approved','superseded','cancelled')),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create index if not exists employment_compensation_employee_effective_idx
  on public.employment_compensation_items(employee_id, effective_from desc, effective_to);
create index if not exists employment_compensation_workspace_approved_idx
  on public.employment_compensation_items(workspace_id, status, effective_from);

create table if not exists public.employment_commission_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  employee_id uuid references public.employees(id) on delete cascade,
  contract_id uuid references public.employment_contracts(id) on delete cascade,
  basis text not null check (basis in ('successful_sales','accepted_quotation','awarded_tender','collected_payment','revenue','gross_margin','completed_assignment','fixed_amount','percentage_of_collected_revenue','percentage_of_gross_margin','per_unit','other')),
  rate numeric(12,4) not null check (rate >= 0),
  eligibility_conditions jsonb not null default '{}'::jsonb,
  payment_schedule text not null default 'monthly' check (payment_schedule in ('monthly','quarterly','on_collection','on_acceptance','one_time')),
  minimum_basis_amount numeric(14,2) not null default 0 check (minimum_basis_amount >= 0),
  maximum_amount numeric(14,2),
  currency_code text not null default 'ETB',
  effective_from date not null,
  effective_to date,
  status text not null default 'draft' check (status in ('draft','active','inactive','archived')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name, effective_from),
  check (effective_to is null or effective_to >= effective_from)
  ,check (maximum_amount is null or maximum_amount >= 0)
  ,check (jsonb_typeof(eligibility_conditions) = 'object')
);
alter table public.employment_commission_rules drop constraint if exists employment_commission_rules_basis_check;
alter table public.employment_commission_rules add constraint employment_commission_rules_basis_check
  check (basis in ('successful_sales','accepted_quotation','awarded_tender','collected_payment','revenue','gross_margin','completed_assignment','fixed_amount','percentage_of_collected_revenue','percentage_of_gross_margin','per_unit','other'));

create table if not exists public.employment_commission_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  contract_id uuid references public.employment_contracts(id) on delete restrict,
  rule_id uuid references public.employment_commission_rules(id) on delete set null,
  related_contract_id uuid references public.contracts(id) on delete set null,
  related_project_id uuid references public.projects(id) on delete set null,
  source_reference text,
  description text not null,
  basis_amount numeric(14,2) not null default 0 check (basis_amount >= 0),
  amount numeric(14,2) not null check (amount >= 0),
  currency_code text not null default 'ETB',
  earned_on date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid','reversed')),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  payslip_id uuid references public.payslips(id) on delete set null,
  paid_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, source_reference, employee_id)
);
create index if not exists employment_commission_payroll_idx
  on public.employment_commission_entries(workspace_id, employee_id, earned_on, status);

create table if not exists public.employment_deliverables (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  contract_id uuid not null references public.employment_contracts(id) on delete restrict,
  title text not null,
  description text,
  expected_output text,
  starts_on date,
  acceptance_criteria text,
  due_on date,
  status text not null default 'not_started' check (status in ('not_started','in_progress','blocked','submitted','under_review','accepted','revision_required','completed','cancelled')),
  weight numeric(5,2) check (weight is null or weight between 0 and 100),
  payment_amount numeric(14,2) check (payment_amount is null or payment_amount >= 0),
  completion_percentage numeric(5,2) not null default 0 check (completion_percentage between 0 and 100),
  reviewer_id uuid references public.profiles(id) on delete set null,
  evidence_notes text,
  submitted_at timestamptz,
  submitted_by uuid references public.profiles(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  kpi_id uuid references public.kpis(id) on delete set null,
  evidence_document_id uuid references public.documents(id) on delete set null,
  completed_at timestamptz,
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employment_deliverables_employee_due_idx
  on public.employment_deliverables(employee_id, due_on, status);
create index if not exists employment_deliverables_contract_idx
  on public.employment_deliverables(contract_id, due_on);
alter table public.tasks add column if not exists employment_deliverable_id uuid references public.employment_deliverables(id) on delete set null;
create index if not exists tasks_employment_deliverable_idx on public.tasks(employment_deliverable_id) where employment_deliverable_id is not null;
alter table public.kpis add column if not exists employment_contract_id uuid references public.employment_contracts(id) on delete set null;
create index if not exists kpis_employment_contract_idx on public.kpis(employment_contract_id) where employment_contract_id is not null;

create table if not exists public.employment_performance_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  contract_id uuid references public.employment_contracts(id) on delete set null,
  period_start date not null,
  period_end date not null,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft','submitted','approved','acknowledged','cancelled')),
  weighted_score numeric(5,2),
  summary text,
  strengths text,
  development_plan text,
  employee_comment text,
  next_review_on date,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  acknowledged_at timestamptz,
  snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start),
  check (weighted_score is null or weighted_score between 0 and 100)
);
create index if not exists employment_performance_reviews_employee_idx
  on public.employment_performance_reviews(employee_id, period_end desc);
create index if not exists employment_performance_reviews_workspace_idx
  on public.employment_performance_reviews(workspace_id, period_end desc, status);

create table if not exists public.employment_performance_review_items (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.employment_performance_reviews(id) on delete restrict,
  kpi_id uuid references public.kpis(id) on delete set null,
  deliverable_id uuid references public.employment_deliverables(id) on delete set null,
  criterion text not null,
  measurement_method text not null check (measurement_method in ('higher_is_better','lower_is_better','binary')),
  target_value numeric(16,2),
  actual_value numeric(16,2),
  weight numeric(5,2) not null check (weight > 0 and weight <= 100),
  score numeric(5,2) check (score is null or score between 0 and 100),
  evidence text,
  reviewer_comment text,
  created_at timestamptz not null default now()
);
alter table public.employment_performance_review_items
  add column if not exists baseline_value numeric(16,2),
  add column if not exists measurement_frequency text not null default 'monthly',
  add column if not exists data_source text;
alter table public.employment_performance_review_items drop constraint if exists employment_performance_review_items_frequency_check;
alter table public.employment_performance_review_items add constraint employment_performance_review_items_frequency_check
  check (measurement_frequency in ('weekly','monthly','quarterly','annual'));
create index if not exists employment_performance_review_items_review_idx
  on public.employment_performance_review_items(review_id);

create or replace function private.calculate_employment_review_item_score()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.target_value is null or new.actual_value is null then new.score := null;
  elsif new.measurement_method='binary' then new.score := case when new.actual_value >= coalesce(nullif(new.target_value,0),1) then 100 else 0 end;
  elsif new.measurement_method='lower_is_better' then new.score := case when new.actual_value <= new.target_value then 100 else greatest(0,round((new.target_value/nullif(new.actual_value,0))*100,2)) end;
  else new.score := least(100,greatest(0,round((new.actual_value/nullif(new.target_value,0))*100,2)));
  end if;
  return new;
end;
$$;
revoke all on function private.calculate_employment_review_item_score() from public,anon,authenticated;
drop trigger if exists calculate_employment_review_item_score_before_change on public.employment_performance_review_items;
create trigger calculate_employment_review_item_score_before_change before insert or update of target_value,actual_value,measurement_method on public.employment_performance_review_items
  for each row execute function private.calculate_employment_review_item_score();

create table if not exists public.employment_notice_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contract_id uuid not null references public.employment_contracts(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  event_key text not null,
  scheduled_for date not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (contract_id, recipient_id, event_key, scheduled_for)
);

create table if not exists public.employment_reminder_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  contract_expiry_days integer[] not null default array[30,14,7,1],
  probation_end_days integer[] not null default array[14,7,1],
  deliverable_due_days integer[] not null default array[7,3,1],
  review_due_days integer[] not null default array[14,7,1],
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (cardinality(contract_expiry_days) between 1 and 12 and 0 < all(contract_expiry_days)),
  check (cardinality(probation_end_days) between 1 and 12 and 0 < all(probation_end_days)),
  check (cardinality(deliverable_due_days) between 1 and 12 and 0 < all(deliverable_due_days)),
  check (cardinality(review_due_days) between 1 and 12 and 0 < all(review_due_days))
);

create table if not exists public.employment_review_notice_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  review_id uuid not null references public.employment_performance_reviews(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  event_key text not null,
  scheduled_for date not null,
  created_at timestamptz not null default now(),
  unique (review_id, recipient_id, event_key, scheduled_for)
);

create table if not exists public.employment_statutory_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  rule_code text not null,
  effective_from date not null,
  effective_to date,
  values jsonb not null,
  source_reference text,
  configured_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, rule_code, effective_from),
  check (effective_to is null or effective_to >= effective_from),
  check (jsonb_typeof(values) = 'object')
);
create index if not exists employment_statutory_rules_effective_idx
  on public.employment_statutory_rules(workspace_id, rule_code, effective_from desc);

create or replace function private.notification_event_category(p_event text)
returns text language sql immutable set search_path = '' as $$
  select case
    when upper(p_event) like 'CHAT_%' then 'chat'
    when upper(p_event) like 'SUPPORT_%' then 'support'
    when upper(p_event) like 'TASK_%' or upper(p_event) like 'PROJECT_%' then 'work'
    when upper(p_event) like 'TENDER_%' then 'tenders'
    when upper(p_event) like 'LETTER_%' or upper(p_event) like 'DOCUMENT_%' then 'documents'
    when upper(p_event) like 'PAYROLL_%' or upper(p_event) like 'FINANCE_%' then 'finance'
    when upper(p_event) like 'EMPLOYMENT_%' then 'people'
    else 'general'
  end;
$$;
revoke all on function private.notification_event_category(text) from public,anon,authenticated;

-- These effective-dated federal defaults are editable only by adding a future
-- rule row. Confirm current applicability for each employee and payroll period.
insert into public.employment_statutory_rules(workspace_id,rule_code,effective_from,values,source_reference)
select workspace.id,'monthly_employment_income_tax',date '2025-09-01',
  '{"bands":[{"from":0,"to":2000,"rate":0},{"from":2000,"to":4000,"rate":0.15},{"from":4000,"to":7000,"rate":0.20},{"from":7000,"to":10000,"rate":0.25},{"from":10000,"to":14000,"rate":0.30},{"from":14000,"to":null,"rate":0.35}],"method":"progressive"}'::jsonb,
  'Federal Negarit Gazette No. 64, Income Tax (Amendment) Proclamation No. 1395/2025, https://www.ffic.gov.et/Portals/0/1395-2017.pdf'
from public.workspaces workspace
on conflict(workspace_id,rule_code,effective_from) do nothing;
insert into public.employment_statutory_rules(workspace_id,rule_code,effective_from,values,source_reference)
select workspace.id,'private_employee_pension',date '2022-03-18',
  '{"employee_rate":0.07,"employer_rate":0.11,"basis":"salary","applicable_after_days":45}'::jsonb,
  'Private Organization Employees Pension Proclamation No. 1268/2022, Federal Negarit Gazette No. 16, https://www.ffic.gov.et/Portals/0/______1268.pdf'
from public.workspaces workspace
on conflict(workspace_id,rule_code,effective_from) do nothing;
insert into public.employment_statutory_rules(workspace_id,rule_code,effective_from,values,source_reference)
select workspace.id,'labour_contract_guidance',date '2019-09-05',
  '{"probation_max_working_days":60,"standard_max_weekly_hours":48,"timezone":"Africa/Addis_Ababa"}'::jsonb,
  'Labour Proclamation No. 1156/2019, Ministry of Justice, https://justice.gov.et/en/law/labour-proclamation/'
from public.workspaces workspace
on conflict(workspace_id,rule_code,effective_from) do nothing;

alter table public.payslips
  add column if not exists taxable_allowances numeric(14,2) not null default 0,
  add column if not exists nontaxable_allowances numeric(14,2) not null default 0,
  add column if not exists pensionable_salary numeric(14,2) not null default 0,
  add column if not exists other_deductions numeric(14,2) not null default 0,
  add column if not exists pension_eligible boolean not null default false,
  add column if not exists commission_total numeric(14,2) not null default 0,
  add column if not exists income_tax numeric(14,2) not null default 0,
  add column if not exists employee_pension numeric(14,2) not null default 0,
  add column if not exists employer_pension numeric(14,2) not null default 0;

create or replace function private.calculate_employment_payroll_statutory()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cycle_end date; workspace_value uuid; employee_hire_date date; tax_rule jsonb; pension_rule jsonb;
  taxable numeric(14,2); floor_value numeric; ceiling_value numeric; rate_value numeric; calculated_tax numeric := 0;
  pension_age integer; statutory_employee numeric(14,2) := 0; statutory_employer numeric(14,2) := 0; requested_deductions numeric(14,2);
begin
  select cycle.period_end,cycle.workspace_id into cycle_end,workspace_value from public.payroll_cycles cycle where cycle.id=new.payroll_cycle_id;
  if cycle_end is null then raise exception 'Payroll cycle is required.' using errcode='23503'; end if;
  requested_deductions := coalesce(new.deductions,0);
  select employee.hire_date into employee_hire_date from public.employees employee where employee.id=new.employee_id;
  select rule.values into tax_rule from public.employment_statutory_rules rule
    where rule.workspace_id=workspace_value and rule.rule_code='monthly_employment_income_tax'
      and rule.effective_from<=cycle_end and (rule.effective_to is null or rule.effective_to>=cycle_end)
    order by rule.effective_from desc limit 1;
  taxable := greatest(0,coalesce(new.gross_pay,0)-coalesce(new.nontaxable_allowances,0));
  if jsonb_typeof(tax_rule->'bands')='array' then
    for floor_value,ceiling_value,rate_value in
      select (band->>'from')::numeric, nullif(band->>'to','')::numeric, (band->>'rate')::numeric
      from jsonb_array_elements(tax_rule->'bands') as item(band)
    loop
      calculated_tax := calculated_tax + greatest(0,least(taxable,coalesce(ceiling_value,taxable))-floor_value)*rate_value;
    end loop;
  end if;
  new.income_tax := round(calculated_tax,2);
  select rule.values into pension_rule from public.employment_statutory_rules rule
    where rule.workspace_id=workspace_value and rule.rule_code='private_employee_pension'
      and rule.effective_from<=cycle_end and (rule.effective_to is null or rule.effective_to>=cycle_end)
    order by rule.effective_from desc limit 1;
  pension_age := case when employee_hire_date is null then 0 else cycle_end-employee_hire_date end;
  if new.pension_eligible and pension_age >= coalesce((pension_rule->>'applicable_after_days')::integer,45) then
    statutory_employee := round(coalesce(new.pensionable_salary,0)*coalesce((pension_rule->>'employee_rate')::numeric,0),2);
    statutory_employer := round(coalesce(new.pensionable_salary,0)*coalesce((pension_rule->>'employer_rate')::numeric,0),2);
  end if;
  new.employee_pension := statutory_employee;
  new.employer_pension := statutory_employer;
  if tg_op='INSERT' then
    new.other_deductions := greatest(0,requested_deductions-new.income_tax-new.employee_pension);
  elsif new.deductions is distinct from old.deductions then
    if requested_deductions < new.income_tax+new.employee_pension then
      raise exception 'Payroll deductions cannot be less than the calculated income tax and employee pension.' using errcode='22023';
    end if;
    new.other_deductions := requested_deductions-new.income_tax-new.employee_pension;
  else
    new.other_deductions := coalesce(old.other_deductions,0);
  end if;
  new.deductions := new.income_tax+new.employee_pension+new.other_deductions;
  new.net_pay := greatest(0,coalesce(new.gross_pay,0)-new.deductions);
  return new;
end;
$$;
revoke all on function private.calculate_employment_payroll_statutory() from public,anon,authenticated;
drop trigger if exists calculate_employment_payroll_statutory_before_change on public.payslips;
create trigger calculate_employment_payroll_statutory_before_change before insert or update on public.payslips
  for each row when (new.published_at is null) execute function private.calculate_employment_payroll_statutory();

create or replace function private.mark_payroll_commissions_paid()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.published_at is not null or new.published_at is null then return new; end if;
  update public.employment_commission_entries commission
  set status='paid',paid_at=coalesce(commission.paid_at,new.published_at),updated_at=now()
  where commission.status='approved' and commission.payslip_id in (select slip.id from public.payslips slip where slip.payroll_cycle_id=new.id);
  return new;
end;
$$;
revoke all on function private.mark_payroll_commissions_paid() from public,anon,authenticated;
drop trigger if exists mark_payroll_commissions_paid_after_publish on public.payroll_cycles;
create trigger mark_payroll_commissions_paid_after_publish after update of published_at on public.payroll_cycles
  for each row when (old.published_at is null and new.published_at is not null) execute function private.mark_payroll_commissions_paid();

-- Generated Word/PDF and signed agreement copies remain in private storage.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('betanor-employment-contracts', 'betanor-employment-contracts', false, 26214400,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "employment agreement private files read" on storage.objects;
create policy "employment agreement private files read" on storage.objects for select to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    join public.employees employee on employee.id = agreement.employee_id
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and ((select private.owns_employee(agreement.employee_id))
        or (select private.has_permission('employment.compensation.read', employee.workspace_id))
        or (select private.has_permission('employment.compensation.manage', employee.workspace_id))
        or (select private.has_permission('payroll.manage', employee.workspace_id))
        or exists(select 1 from public.employees signer where signer.id=agreement.signatory_employee_id and signer.profile_id=(select auth.uid()))
        or (select private.has_permission('hr.manage', employee.workspace_id)))
  ));
drop policy if exists "employment agreement private files upload" on storage.objects;
create policy "employment agreement private files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and (
        (name=agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf' and agreement.workflow_status='published' and (
          (select private.has_permission('employment.contract.sign',agreement.workspace_id))
          or exists(select 1 from public.employees signer where signer.id=agreement.signatory_employee_id and signer.profile_id=(select auth.uid()))
        ))
        or (name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
          and agreement.workflow_status in ('draft','approved','published')
          and ((select private.has_permission('employment.contract.manage',agreement.workspace_id)) or (select private.has_permission('hr.manage',agreement.workspace_id))))
      )
  ));
drop policy if exists "employment agreement private files update" on storage.objects;
create policy "employment agreement private files update" on storage.objects for update to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and agreement.workflow_status in ('draft','approved','published')
      and name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and (select private.has_permission('employment.contract.manage', agreement.workspace_id))
  )) with check (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and agreement.workflow_status in ('draft','approved','published')
      and (select private.has_permission('employment.contract.manage',agreement.workspace_id))
  ));
drop policy if exists "employment agreement private files delete" on storage.objects;
create policy "employment agreement private files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'betanor-employment-contracts' and exists (
    select 1 from public.employment_contracts agreement
    where agreement.workspace_id::text = (storage.foldername(name))[1]
      and agreement.id::text = (storage.foldername(name))[2]
      and agreement.workflow_status in ('draft','approved','published')
      and name<>agreement.workspace_id::text||'/'||agreement.id::text||'/signed.pdf'
      and (select private.has_permission('employment.contract.manage', agreement.workspace_id))
  ));

insert into public.permissions(code,module,description) values
  ('employment.contract.read_self','employment','Read own employment agreement and history'),
  ('employment.contract.read_all','employment','Read employment agreements for the workspace'),
  ('employment.contract.manage','employment','Create and edit draft employment agreements'),
  ('employment.contract.approve','employment','Approve employment agreements and amendments'),
  ('employment.contract.publish','employment','Publish generated employment agreements'),
  ('employment.contract.sign','employment','Record authorized employment agreement signature'),
  ('employment.contract.archive','employment','Archive and restore employment agreements'),
  ('employment.template.manage','employment','Manage employment agreement templates'),
  ('employment.compensation.read','employment','Read compensation history and approved compensation items'),
  ('employment.compensation.manage','employment','Create and approve compensation history items'),
  ('employment.commission.manage','employment','Manage commission rules and approve commission entries'),
  ('employment.deliverable.manage','employment','Manage contractual deliverables linked to tasks'),
  ('employment.performance.read_self','employment','Read own performance reviews'),
  ('employment.performance.read_team','employment','Read team performance reviews'),
  ('employment.performance.manage','employment','Create, review, and approve performance reviews'),
  ('employment.reminder.manage','employment','Configure employment agreement, probation, deliverable, and review reminders'),
  ('employment.statutory.manage','employment','Configure effective-dated statutory payroll rules')
on conflict (code) do update set module = excluded.module, description = excluded.description;

with grants(role_code, permission_code) as (values
  ('SUPER_ADMIN','employment.contract.read_all'),('SUPER_ADMIN','employment.contract.manage'),('SUPER_ADMIN','employment.contract.approve'),('SUPER_ADMIN','employment.contract.publish'),('SUPER_ADMIN','employment.contract.sign'),('SUPER_ADMIN','employment.contract.archive'),('SUPER_ADMIN','employment.template.manage'),('SUPER_ADMIN','employment.compensation.read'),('SUPER_ADMIN','employment.compensation.manage'),('SUPER_ADMIN','employment.commission.manage'),('SUPER_ADMIN','employment.deliverable.manage'),('SUPER_ADMIN','employment.performance.read_team'),('SUPER_ADMIN','employment.performance.manage'),('SUPER_ADMIN','employment.reminder.manage'),('SUPER_ADMIN','employment.statutory.manage'),
  ('ADMIN','employment.contract.read_all'),('ADMIN','employment.contract.manage'),('ADMIN','employment.contract.approve'),('ADMIN','employment.contract.publish'),('ADMIN','employment.contract.sign'),('ADMIN','employment.contract.archive'),('ADMIN','employment.template.manage'),('ADMIN','employment.compensation.read'),('ADMIN','employment.compensation.manage'),('ADMIN','employment.commission.manage'),('ADMIN','employment.deliverable.manage'),('ADMIN','employment.performance.read_team'),('ADMIN','employment.performance.manage'),('ADMIN','employment.reminder.manage'),('ADMIN','employment.statutory.manage'),
  ('HR_MANAGER','employment.contract.read_all'),('HR_MANAGER','employment.contract.manage'),('HR_MANAGER','employment.contract.approve'),('HR_MANAGER','employment.contract.publish'),('HR_MANAGER','employment.contract.archive'),('HR_MANAGER','employment.template.manage'),('HR_MANAGER','employment.compensation.read'),('HR_MANAGER','employment.compensation.manage'),('HR_MANAGER','employment.commission.manage'),('HR_MANAGER','employment.deliverable.manage'),('HR_MANAGER','employment.performance.read_team'),('HR_MANAGER','employment.performance.manage'),('HR_MANAGER','employment.reminder.manage'),
  ('HR_STAFF','employment.contract.read_all'),('HR_STAFF','employment.contract.manage'),('HR_STAFF','employment.template.manage'),('HR_STAFF','employment.deliverable.manage'),
  ('MANAGEMENT','employment.contract.read_all'),('MANAGEMENT','employment.contract.approve'),('MANAGEMENT','employment.contract.sign'),('MANAGEMENT','employment.contract.archive'),('MANAGEMENT','employment.compensation.read'),('MANAGEMENT','employment.commission.manage'),('MANAGEMENT','employment.deliverable.manage'),('MANAGEMENT','employment.performance.read_team'),('MANAGEMENT','employment.performance.manage'),
  ('FINANCE_MANAGER','employment.contract.read_all'),('FINANCE_MANAGER','employment.compensation.read'),('FINANCE_MANAGER','employment.commission.manage'),('FINANCE_MANAGER','employment.statutory.manage'),
  ('TEAM_LEAD','employment.performance.read_team'),('TEAM_LEAD','employment.deliverable.manage')
)
insert into public.role_permissions(role_id,permission_id)
select role.id, permission.id from grants
join public.roles role on role.workspace_id is null and role.code = grants.role_code and role.role_type = 'staff'
join public.permissions permission on permission.code = grants.permission_code
on conflict do nothing;

insert into public.role_permissions(role_id,permission_id)
select role.id, permission.id from public.roles role
join public.permissions permission on permission.code in ('employment.contract.read_self','employment.performance.read_self')
where role.workspace_id is null and role.role_type = 'staff'
  and role.code in ('SUPER_ADMIN','ADMIN','MANAGEMENT','HR_MANAGER','HR_STAFF','FINANCE_MANAGER','FINANCE_STAFF','SALES_MANAGER','SALES_STAFF','PROJECT_MANAGER','TEAM_LEAD','TECHNICAL_STAFF','SUPPORT_STAFF','CONTENT_EDITOR','EMPLOYEE','VIEWER')
on conflict do nothing;

alter table public.employment_contract_templates enable row level security;
alter table public.employment_contract_versions enable row level security;
alter table public.employment_contract_amendments enable row level security;
alter table public.employment_compensation_items enable row level security;
alter table public.employment_commission_rules enable row level security;
alter table public.employment_commission_entries enable row level security;
alter table public.employment_deliverables enable row level security;
alter table public.employment_performance_reviews enable row level security;
alter table public.employment_performance_review_items enable row level security;
alter table public.employment_notice_events enable row level security;
alter table public.employment_reminder_settings enable row level security;
alter table public.employment_review_notice_events enable row level security;
alter table public.employment_statutory_rules enable row level security;

revoke all on public.employment_contract_templates, public.employment_contract_versions,
  public.employment_contract_amendments, public.employment_compensation_items,
  public.employment_commission_rules, public.employment_commission_entries,
  public.employment_deliverables, public.employment_performance_reviews,
  public.employment_performance_review_items, public.employment_notice_events,
  public.employment_reminder_settings, public.employment_review_notice_events,
  public.employment_statutory_rules from anon, authenticated;
grant select, insert, update, delete on public.employment_contract_templates,
  public.employment_contract_amendments, public.employment_compensation_items,
  public.employment_commission_rules, public.employment_commission_entries,
  public.employment_deliverables, public.employment_performance_reviews,
  public.employment_performance_review_items to authenticated;
grant select on public.employment_contract_versions, public.employment_notice_events,
  public.employment_statutory_rules to authenticated;
grant select on public.employment_reminder_settings to authenticated;
grant insert,update on public.employment_reminder_settings to authenticated;

create policy "employment templates read" on public.employment_contract_templates for select to authenticated
  using ((select private.has_permission('employment.contract.read_all', workspace_id)) or (select private.has_permission('employment.template.manage', workspace_id)));
create policy "employment templates manage" on public.employment_contract_templates for all to authenticated
  using ((select private.has_permission('employment.template.manage', workspace_id)))
  with check ((select private.has_permission('employment.template.manage', workspace_id)));

create policy "employment versions read" on public.employment_contract_versions for select to authenticated
  using ((select private.owns_employee((select employee_id from public.employment_contracts where id = contract_id)))
    or exists(select 1 from public.employment_contracts agreement join public.employees signer on signer.id=agreement.signatory_employee_id where agreement.id=contract_id and signer.profile_id=(select auth.uid()))
    or (select private.has_permission('employment.contract.read_all', workspace_id))
    or (select private.has_permission('employment.contract.manage', workspace_id))
    or (select private.has_permission('hr.read', workspace_id))
    or (select private.has_permission('hr.manage', workspace_id)));

create policy "employment amendments read" on public.employment_contract_amendments for select to authenticated
  using ((select private.owns_employee((select employee_id from public.employment_contracts where id = contract_id)))
    or (select private.has_permission('employment.contract.read_all', workspace_id))
    or (select private.has_permission('employment.contract.manage', workspace_id))
    or (select private.has_permission('hr.read', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment amendments manage drafts" on public.employment_contract_amendments for insert to authenticated
  with check ((select private.has_permission('employment.contract.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment amendments update drafts" on public.employment_contract_amendments for update to authenticated
  using (((select private.has_permission('employment.contract.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status in ('draft','submitted'))
  with check (((select private.has_permission('employment.contract.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status in ('draft','submitted'));
create policy "employment amendments delete drafts" on public.employment_contract_amendments for delete to authenticated
  using (((select private.has_permission('employment.contract.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status='draft');

create policy "employment compensation read self or authorized" on public.employment_compensation_items for select to authenticated
  using ((select private.owns_employee(employee_id))
    or (select private.has_permission('employment.compensation.read', workspace_id))
    or (select private.has_permission('employment.compensation.manage', workspace_id))
    or (select private.has_permission('payroll.manage', workspace_id))
    or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment compensation create" on public.employment_compensation_items for insert to authenticated
  with check ((select private.has_permission('employment.compensation.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment compensation update draft" on public.employment_compensation_items for update to authenticated
  using (((select private.has_permission('employment.compensation.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status = 'draft')
  with check (((select private.has_permission('employment.compensation.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status = 'draft');
create policy "employment compensation delete draft" on public.employment_compensation_items for delete to authenticated
  using (((select private.has_permission('employment.compensation.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status='draft');

create policy "employment commission rules read" on public.employment_commission_rules for select to authenticated
  using ((select private.has_permission('employment.commission.manage', workspace_id)) or (select private.has_permission('employment.contract.read_all', workspace_id)));
create policy "employment commission rules create" on public.employment_commission_rules for insert to authenticated
  with check ((select private.has_permission('employment.commission.manage',workspace_id)) and status='draft');
create policy "employment commission rules update draft" on public.employment_commission_rules for update to authenticated
  using ((select private.has_permission('employment.commission.manage',workspace_id)) and status='draft')
  with check ((select private.has_permission('employment.commission.manage',workspace_id)) and status='draft');
create policy "employment commission rules delete draft" on public.employment_commission_rules for delete to authenticated
  using ((select private.has_permission('employment.commission.manage',workspace_id)) and status='draft');
create policy "employment commissions read self or authorized" on public.employment_commission_entries for select to authenticated
  using ((select private.owns_employee(employee_id)) or (select private.has_permission('employment.commission.manage', workspace_id)) or (select private.has_permission('employment.compensation.read', workspace_id)) or (select private.has_permission('payroll.manage', workspace_id)));
create policy "employment commissions create" on public.employment_commission_entries for insert to authenticated
  with check ((select private.has_permission('employment.commission.manage', workspace_id)) and status='pending' and payslip_id is null);
create policy "employment commissions update pending" on public.employment_commission_entries for update to authenticated
  using ((select private.has_permission('employment.commission.manage', workspace_id)) and status in ('pending','approved'))
  with check ((select private.has_permission('employment.commission.manage', workspace_id)) and status in ('pending','approved'));
create policy "payroll links approved commissions" on public.employment_commission_entries for update to authenticated
  using ((select private.has_permission('payroll.manage',workspace_id)) and status='approved' and payslip_id is null)
  with check ((select private.has_permission('payroll.manage',workspace_id)) and status='approved' and exists(
    select 1 from public.payslips slip join public.payroll_cycles cycle on cycle.id=slip.payroll_cycle_id
    where slip.id=payslip_id and slip.employee_id=employment_commission_entries.employee_id and cycle.workspace_id=employment_commission_entries.workspace_id and cycle.status='draft' and cycle.published_at is null));
create policy "employment commissions delete pending" on public.employment_commission_entries for delete to authenticated
  using ((select private.has_permission('employment.commission.manage', workspace_id)) and status='pending');

create policy "employment deliverables read self or authorized" on public.employment_deliverables for select to authenticated
  using ((select private.owns_employee(employee_id)) or (select private.has_permission('employment.deliverable.manage', workspace_id)) or (select private.has_permission('employment.contract.read_all', workspace_id)) or (select private.has_permission('hr.read', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment deliverables create" on public.employment_deliverables for insert to authenticated
  with check (((select private.has_permission('employment.deliverable.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id))) and status='not_started');
create policy "employment deliverables update" on public.employment_deliverables for update to authenticated
  using ((select private.has_permission('employment.deliverable.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)))
  with check ((select private.has_permission('employment.deliverable.manage', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employees update own deliverable progress" on public.employment_deliverables for update to authenticated
  using ((select private.owns_employee(employee_id)) and status in ('not_started','in_progress','revision_required'))
  with check ((select private.owns_employee(employee_id)) and status in ('not_started','in_progress','submitted') and completion_percentage between 0 and 100);
create policy "employment managers delete unstarted deliverables" on public.employment_deliverables for delete to authenticated
  using (((select private.has_permission('employment.deliverable.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id))) and status='not_started');

create policy "employment reviews read self or authorized" on public.employment_performance_reviews for select to authenticated
  using ((select private.owns_employee(employee_id)) or (select private.has_permission('employment.performance.read_team', workspace_id)) or (select private.has_permission('employment.performance.manage', workspace_id)) or (select private.has_permission('kpi.review', workspace_id)));
create policy "employment reviews create" on public.employment_performance_reviews for insert to authenticated
  with check (((select private.has_permission('employment.performance.manage', workspace_id)) or (select private.has_permission('kpi.review', workspace_id))) and status='draft' and approved_at is null and snapshot is null);
create policy "employment reviews update draft" on public.employment_performance_reviews for update to authenticated
  using (((select private.has_permission('employment.performance.manage', workspace_id)) or (select private.has_permission('kpi.review', workspace_id))) and status in ('draft','submitted'))
  with check (((select private.has_permission('employment.performance.manage', workspace_id)) or (select private.has_permission('kpi.review', workspace_id))) and status in ('draft','submitted'));
create policy "employment review items read" on public.employment_performance_review_items for select to authenticated
  using (exists (select 1 from public.employment_performance_reviews review where review.id = review_id and
    ((select private.owns_employee(review.employee_id)) or (select private.has_permission('employment.performance.read_team', review.workspace_id)) or (select private.has_permission('employment.performance.manage', review.workspace_id)) or (select private.has_permission('kpi.review', review.workspace_id)))));
create policy "employment review items manage draft" on public.employment_performance_review_items for all to authenticated
  using (exists (select 1 from public.employment_performance_reviews review where review.id = review_id and review.status = 'draft' and ((select private.has_permission('employment.performance.manage', review.workspace_id)) or (select private.has_permission('kpi.review', review.workspace_id)))))
  with check (exists (select 1 from public.employment_performance_reviews review where review.id = review_id and review.status = 'draft' and ((select private.has_permission('employment.performance.manage', review.workspace_id)) or (select private.has_permission('kpi.review', review.workspace_id)))));
create policy "employment notices read self or HR" on public.employment_notice_events for select to authenticated
  using (recipient_id = (select auth.uid()) or (select private.has_permission('employment.contract.read_all', workspace_id)) or (select private.has_permission('hr.manage', workspace_id)));
create policy "employment reminder settings read authorized" on public.employment_reminder_settings for select to authenticated
  using ((select private.has_permission('employment.reminder.manage',workspace_id)) or (select private.has_permission('employment.contract.read_all',workspace_id)) or (select private.has_permission('hr.manage',workspace_id)));
create policy "employment reminder settings manage" on public.employment_reminder_settings for all to authenticated
  using ((select private.has_permission('employment.reminder.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id)))
  with check ((select private.has_permission('employment.reminder.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id)));
create policy "employment review notices read self or HR" on public.employment_review_notice_events for select to authenticated
  using (recipient_id=(select auth.uid()) or (select private.has_permission('employment.performance.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id)));
create policy "employment statutory rules read authorized" on public.employment_statutory_rules for select to authenticated
  using ((select private.has_permission('employment.statutory.manage', workspace_id)) or (select private.has_permission('payroll.manage', workspace_id)));
grant insert on public.employment_statutory_rules to authenticated;
create policy "employment statutory rules add new effective date" on public.employment_statutory_rules for insert to authenticated
  with check ((select private.has_permission('employment.statutory.manage',workspace_id)) and effective_from > (now() at time zone 'Africa/Addis_Ababa')::date);

-- Status and approval columns are only writable through audited RPCs. Payroll
-- can link approved commissions to a draft payslip, but cannot set payment state.
revoke update on public.employment_commission_entries from authenticated;
grant update (description,source_reference,basis_amount,amount,currency_code,earned_on,payslip_id) on public.employment_commission_entries to authenticated;
revoke insert,update,delete on public.employment_performance_reviews from authenticated;
revoke update on public.employment_deliverables from authenticated;
grant update (title,description,expected_output,starts_on,acceptance_criteria,due_on,weight,payment_amount,reviewer_id,evidence_notes,completion_percentage)
  on public.employment_deliverables to authenticated;

-- Payroll remains the pay-run source of truth. A posted journal is never created
-- automatically: publishing the pay run prepares a balanced draft for Finance.
alter table public.journal_entries add column if not exists source_entity_id uuid;
create unique index if not exists journal_entries_source_entity_uq
  on public.journal_entries(workspace_id,source_type,source_entity_id) where source_entity_id is not null;

create or replace function private.create_payroll_journal_draft()
returns trigger language plpgsql security definer set search_path = '' as $$
declare base_expense uuid; pension_expense uuid; payroll_payable uuid; tax_payable uuid; pension_payable uuid; other_deduction_payable uuid;
  entry_id uuid; entry_no text; gross_total numeric(14,2); net_total numeric(14,2); tax_total numeric(14,2);
  employee_pension_total numeric(14,2); employer_pension_total numeric(14,2); other_deduction_total numeric(14,2); cycle_end date;
begin
  if old.published_at is not null or new.published_at is null then return new; end if;
  select coalesce(sum(gross_pay),0),coalesce(sum(net_pay),0),coalesce(sum(income_tax),0),
    coalesce(sum(employee_pension),0),coalesce(sum(employer_pension),0),coalesce(sum(other_deductions),0)
    into gross_total,net_total,tax_total,employee_pension_total,employer_pension_total,other_deduction_total
  from public.payslips where payroll_cycle_id=new.id;
  if gross_total + employer_pension_total <= 0 then return new; end if;
  select period_end into cycle_end from public.payroll_cycles where id=new.id;
  select id into base_expense from public.chart_of_accounts where workspace_id=new.workspace_id and account_code='6010' and is_active;
  select id into payroll_payable from public.chart_of_accounts where workspace_id=new.workspace_id and account_code='2040' and is_active;
  if base_expense is null or payroll_payable is null then raise exception 'Finance chart of accounts needs salary expense 6010 and payroll payable 2040.' using errcode='23514'; end if;
  insert into public.chart_of_accounts(workspace_id,account_code,name,account_type,is_active)
    values(new.workspace_id,'2061','Employee income tax payable','liability',true)
    on conflict(workspace_id,account_code) do update set is_active=true returning id into tax_payable;
  insert into public.chart_of_accounts(workspace_id,account_code,name,account_type,is_active)
    values(new.workspace_id,'2062','Pension contributions payable','liability',true)
    on conflict(workspace_id,account_code) do update set is_active=true returning id into pension_payable;
  insert into public.chart_of_accounts(workspace_id,account_code,name,account_type,is_active)
    values(new.workspace_id,'6015','Employer pension expense','expense',true)
    on conflict(workspace_id,account_code) do update set is_active=true returning id into pension_expense;
  if other_deduction_total > 0 then
    insert into public.chart_of_accounts(workspace_id,account_code,name,account_type,is_active)
      values(new.workspace_id,'2063','Other payroll deductions payable','liability',true)
      on conflict(workspace_id,account_code) do update set is_active=true returning id into other_deduction_payable;
  end if;
  entry_no := 'PAY-'||to_char(cycle_end,'YYYYMM')||'-'||upper(substr(replace(new.id::text,'-',''),1,8));
  insert into public.journal_entries(workspace_id,entry_number,entry_date,memo,source_type,source_entity_id,status,created_by)
    values(new.workspace_id,entry_no,cycle_end,'Payroll accrual for '||new.period_start||' to '||new.period_end,'payroll_cycle',new.id,'draft',new.published_by)
    on conflict(workspace_id,source_type,source_entity_id) where source_entity_id is not null do nothing
    returning id into entry_id;
  if entry_id is null then return new; end if;
  insert into public.journal_entry_lines(journal_entry_id,account_id,description,debit,credit,currency_code)
  values(entry_id,base_expense,'Gross salaries, allowances and commissions',gross_total,0,'ETB'),
        (entry_id,payroll_payable,'Net payroll payable to employees',0,net_total,'ETB');
  if tax_total > 0 then insert into public.journal_entry_lines(journal_entry_id,account_id,description,debit,credit,currency_code) values(entry_id,tax_payable,'Employment income tax withheld',0,tax_total,'ETB'); end if;
  if employee_pension_total > 0 then insert into public.journal_entry_lines(journal_entry_id,account_id,description,debit,credit,currency_code) values(entry_id,pension_payable,'Employee pension contributions withheld',0,employee_pension_total,'ETB'); end if;
  if other_deduction_total > 0 then insert into public.journal_entry_lines(journal_entry_id,account_id,description,debit,credit,currency_code) values(entry_id,other_deduction_payable,'Other approved payroll deductions payable',0,other_deduction_total,'ETB'); end if;
  if employer_pension_total > 0 then
    insert into public.journal_entry_lines(journal_entry_id,account_id,description,debit,credit,currency_code) values
      (entry_id,pension_expense,'Employer pension expense',employer_pension_total,0,'ETB'),
      (entry_id,pension_payable,'Employer pension contribution payable',0,employer_pension_total,'ETB');
  end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(new.workspace_id,new.published_by,'journal_entry',entry_id,'payroll.journal_draft_created',jsonb_build_object('payroll_cycle_id',new.id,'gross',gross_total,'tax',tax_total,'employee_pension',employee_pension_total,'employer_pension',employer_pension_total));
  return new;
end;
$$;
revoke all on function private.create_payroll_journal_draft() from public,anon,authenticated;
drop trigger if exists payroll_journal_draft_after_publish on public.payroll_cycles;
create trigger payroll_journal_draft_after_publish after update of published_at on public.payroll_cycles
  for each row when (old.published_at is null and new.published_at is not null)
  execute function private.create_payroll_journal_draft();

-- Existing signed agreements are snapshots. A normal role or direct REST update
-- can change their lifecycle metadata, but can never alter the signed terms.
create or replace function private.enforce_employment_workspace_links()
returns trigger language plpgsql security definer set search_path = '' as $$
declare employee_workspace uuid; agreement_workspace uuid; parent_workspace uuid;
begin
  if tg_table_name='employment_contracts' then
    select workspace_id into employee_workspace from public.employees where id=new.employee_id;
    if employee_workspace is distinct from new.workspace_id then raise exception 'Employment agreement employee must belong to its workspace.' using errcode='23514'; end if;
    if new.signatory_employee_id is not null and not exists(select 1 from public.employees where id=new.signatory_employee_id and workspace_id=new.workspace_id) then raise exception 'Assigned signatory must belong to the same workspace.' using errcode='23514'; end if;
    if new.template_id is not null and not exists(select 1 from public.employment_contract_templates where id=new.template_id and workspace_id=new.workspace_id) then raise exception 'Employment template must belong to the same workspace.' using errcode='23514'; end if;
  elsif tg_table_name='employment_contract_amendments' then
    select workspace_id into agreement_workspace from public.employment_contracts where id=new.contract_id;
    if agreement_workspace is distinct from new.workspace_id then raise exception 'Amendment must belong to its agreement workspace.' using errcode='23514'; end if;
  elsif tg_table_name in ('employment_compensation_items','employment_commission_entries','employment_deliverables','employment_performance_reviews') then
    select workspace_id into employee_workspace from public.employees where id=new.employee_id;
    if employee_workspace is distinct from new.workspace_id then raise exception 'Employee record must belong to the agreement workspace.' using errcode='23514'; end if;
    if new.contract_id is not null then
      select workspace_id into agreement_workspace from public.employment_contracts where id=new.contract_id;
      if agreement_workspace is distinct from new.workspace_id or exists(select 1 from public.employment_contracts where id=new.contract_id and employee_id<>new.employee_id) then raise exception 'Related agreement must belong to this employee and workspace.' using errcode='23514'; end if;
    end if;
    if tg_table_name='employment_commission_entries' and new.payslip_id is not null and not exists(
      select 1 from public.payslips slip join public.payroll_cycles cycle on cycle.id=slip.payroll_cycle_id
      where slip.id=new.payslip_id and slip.employee_id=new.employee_id and cycle.workspace_id=new.workspace_id) then
      raise exception 'Commission payroll link must use a payslip for the same employee and workspace.' using errcode='23514';
    end if;
    if tg_table_name='employment_deliverables' and new.project_id is not null then
      select workspace_id into parent_workspace from public.projects where id=new.project_id;
      if parent_workspace is distinct from new.workspace_id then raise exception 'Project must belong to the same workspace.' using errcode='23514'; end if;
    end if;
  elsif tg_table_name='employment_commission_rules' then
    if new.employee_id is not null and not exists(select 1 from public.employees where id=new.employee_id and workspace_id=new.workspace_id) then raise exception 'Commission employee must belong to the same workspace.' using errcode='23514'; end if;
    if new.contract_id is not null and not exists(select 1 from public.employment_contracts where id=new.contract_id and workspace_id=new.workspace_id) then raise exception 'Commission agreement must belong to the same workspace.' using errcode='23514'; end if;
  elsif tg_table_name='employment_performance_review_items' then
    select workspace_id into parent_workspace from public.employment_performance_reviews where id=new.review_id;
    if new.kpi_id is not null and not exists(select 1 from public.kpis where id=new.kpi_id and workspace_id=parent_workspace) then raise exception 'KPI must belong to the review workspace.' using errcode='23514'; end if;
    if new.deliverable_id is not null and not exists(select 1 from public.employment_deliverables where id=new.deliverable_id and workspace_id=parent_workspace) then raise exception 'Deliverable must belong to the review workspace.' using errcode='23514'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_employment_workspace_links() from public,anon,authenticated;
drop trigger if exists enforce_employment_contract_workspace_before_change on public.employment_contracts;
create trigger enforce_employment_contract_workspace_before_change before insert or update on public.employment_contracts for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_amendment_workspace_before_change on public.employment_contract_amendments;
create trigger enforce_employment_amendment_workspace_before_change before insert or update on public.employment_contract_amendments for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_compensation_workspace_before_change on public.employment_compensation_items;
create trigger enforce_employment_compensation_workspace_before_change before insert or update on public.employment_compensation_items for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_commission_workspace_before_change on public.employment_commission_entries;
create trigger enforce_employment_commission_workspace_before_change before insert or update on public.employment_commission_entries for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_commission_rule_workspace_before_change on public.employment_commission_rules;
create trigger enforce_employment_commission_rule_workspace_before_change before insert or update on public.employment_commission_rules for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_deliverable_workspace_before_change on public.employment_deliverables;
create trigger enforce_employment_deliverable_workspace_before_change before insert or update on public.employment_deliverables for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_review_workspace_before_change on public.employment_performance_reviews;
create trigger enforce_employment_review_workspace_before_change before insert or update on public.employment_performance_reviews for each row execute function private.enforce_employment_workspace_links();
drop trigger if exists enforce_employment_review_item_workspace_before_change on public.employment_performance_review_items;
create trigger enforce_employment_review_item_workspace_before_change before insert or update on public.employment_performance_review_items for each row execute function private.enforce_employment_workspace_links();

create or replace function private.protect_signed_employment_contract()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.workflow_status in ('signed','active','suspended','expiring','renewed','completed','expired','terminated') then
    if (to_jsonb(new) - array['workflow_status','status','updated_at','updated_by','terminated_at','termination_reason'])
       is distinct from
       (to_jsonb(old) - array['workflow_status','status','updated_at','updated_by','terminated_at','termination_reason']) then
      raise exception 'Signed employment agreement terms are immutable. Create an amendment.' using errcode = '42501';
    end if;
    if new.workflow_status not in ('signed','active','suspended','expiring','renewed','completed','expired','terminated','archived') then
      raise exception 'A signed employment agreement cannot return to draft or approval.' using errcode = '42501';
    end if;
    if old.workflow_status = 'terminated' and new.workflow_status not in ('terminated','archived') then
      raise exception 'A terminated employment agreement cannot be reactivated.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.protect_signed_employment_contract() from public, anon, authenticated;
drop trigger if exists protect_signed_employment_contract_before_update on public.employment_contracts;
create trigger protect_signed_employment_contract_before_update before update on public.employment_contracts
  for each row execute function private.protect_signed_employment_contract();

create or replace function private.record_employment_contract_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare next_version integer; event_name text; actor uuid := auth.uid();
begin
  select coalesce(max(version_number),0)+1 into next_version from public.employment_contract_versions where contract_id = new.id;
  event_name := case
    when tg_op = 'INSERT' then 'created'
    when old.workflow_status is distinct from new.workflow_status and new.workflow_status='in_review' then 'submitted'
    when old.workflow_status is distinct from new.workflow_status and new.workflow_status='active' then 'activated'
    when old.workflow_status is distinct from new.workflow_status then new.workflow_status
    else 'updated'
  end;
  if event_name not in ('created','updated','submitted','approved','published','signed','active','terminated','archived') then event_name := 'updated'; end if;
  insert into public.employment_contract_versions(workspace_id,contract_id,version_number,event_type,snapshot,content_hash,actor_id)
    values(new.workspace_id,new.id,next_version,event_name,to_jsonb(new),encode(extensions.digest(convert_to(to_jsonb(new)::text,'UTF8'),'sha256'),'hex'),actor);
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(new.workspace_id,actor,'employment_contract',new.id,'employment_contract.'||event_name,
      jsonb_build_object('contract_number',new.contract_number,'workflow_status',new.workflow_status,'version',next_version));
  return new;
end;
$$;
revoke all on function private.record_employment_contract_history() from public, anon, authenticated;
drop trigger if exists record_employment_contract_history_after_change on public.employment_contracts;
create trigger record_employment_contract_history_after_change after insert or update on public.employment_contracts
  for each row execute function private.record_employment_contract_history();

create or replace function private.notify_employment_contract_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare employee_row public.employees%rowtype; notification_type text; notification_title text; notification_body text;
begin
  if tg_op = 'INSERT' then return new; end if;
  if old.workflow_status is not distinct from new.workflow_status then return new; end if;
  select * into employee_row from public.employees where id = new.employee_id;
  if employee_row.profile_id is null then return new; end if;
  notification_type := case new.workflow_status
    when 'in_review' then 'EMPLOYMENT_CONTRACT_REVIEW'
    when 'approved' then 'EMPLOYMENT_CONTRACT_APPROVED'
    when 'published' then 'EMPLOYMENT_CONTRACT_PUBLISHED'
    when 'signed' then 'EMPLOYMENT_CONTRACT_SIGNED'
    when 'active' then 'EMPLOYMENT_CONTRACT_ACTIVE'
    when 'terminated' then 'EMPLOYMENT_CONTRACT_ENDED'
    else 'EMPLOYMENT_CONTRACT_UPDATED' end;
  notification_title := case new.workflow_status
    when 'in_review' then 'Employment agreement submitted for review'
    when 'approved' then 'Employment agreement approved'
    when 'published' then 'Employment agreement ready for signature'
    when 'signed' then 'Employment agreement signed'
    when 'active' then 'Employment agreement is active'
    when 'terminated' then 'Employment agreement ended'
    else 'Employment agreement updated' end;
  notification_body := 'Agreement '||new.contract_number||' status: '||replace(new.workflow_status,'_',' ');
  insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
    values(employee_row.profile_id,notification_type,notification_title,notification_body,'employment_contract',new.id);
  if employee_row.manager_id is not null then
    insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
    select manager.profile_id,notification_type,notification_title,notification_body,'employment_contract',new.id
    from public.employees manager where manager.id=employee_row.manager_id and manager.profile_id is not null;
  end if;
  if new.workflow_status='in_review' then
    insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
    select distinct candidate.id,'EMPLOYMENT_CONTRACT_REVIEW','Employment agreement needs review',
      'Agreement '||new.contract_number||' is ready for approval.','employment_contract',new.id
    from public.profiles candidate
    join public.user_roles assignment on assignment.user_id=candidate.id
    join public.roles assigned_role on assigned_role.id=assignment.role_id and assigned_role.role_type='staff'
    join public.role_permissions granted on granted.role_id=assigned_role.id
    join public.permissions permission on permission.id=granted.permission_id and permission.code='employment.contract.approve'
    where candidate.is_active and (assigned_role.workspace_id is null or assigned_role.workspace_id=new.workspace_id);
  end if;
  return new;
end;
$$;
revoke all on function private.notify_employment_contract_change() from public, anon, authenticated;
drop trigger if exists notify_employment_contract_change_after_update on public.employment_contracts;
create trigger notify_employment_contract_change_after_update after update of workflow_status on public.employment_contracts
  for each row execute function private.notify_employment_contract_change();

create or replace function public.create_employment_contract_draft(p_employee_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare employee_row public.employees%rowtype; dept_code text; year_number integer; sequence_number bigint; reference_number text; new_row public.employment_contracts%rowtype; template_fields jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select * into employee_row from public.employees where id=p_employee_id;
  if employee_row.id is null or not (private.has_permission('employment.contract.manage',employee_row.workspace_id) or private.has_permission('hr.manage',employee_row.workspace_id)) then
    raise exception 'Employment contract management access is required.' using errcode='42501'; end if;
  if nullif(p_payload->>'salary_amount','') is not null and not (private.has_permission('employment.compensation.manage',employee_row.workspace_id) or private.has_permission('hr.manage',employee_row.workspace_id)) then
    raise exception 'Compensation management access is required to enter salary terms.' using errcode='42501'; end if;
  if nullif(p_payload->>'template_id','') is not null then
    select template.fields into template_fields from public.employment_contract_templates template
    where template.id=(p_payload->>'template_id')::uuid and template.workspace_id=employee_row.workspace_id and template.is_active;
    if template_fields is null then raise exception 'Select an active employment agreement template in this workspace.' using errcode='22023'; end if;
    p_payload := template_fields || p_payload;
  end if;
  if coalesce(trim(p_payload->>'title'),'') = '' or coalesce(nullif(p_payload->>'starts_on','')::date, employee_row.hire_date) is null then
    raise exception 'Contract title and start date are required.' using errcode='22023'; end if;
  year_number := extract(year from now() at time zone 'Africa/Addis_Ababa')::integer;
  select upper(regexp_replace(coalesce(department.code,'HR'), '[^A-Z0-9]+', '', 'g')) into dept_code
    from public.departments department where department.id=employee_row.department_id;
  dept_code := coalesce(nullif(dept_code,''),'HR');
  insert into public.employment_contract_number_sequences(workspace_id,period_year,department_code,last_value)
    values(employee_row.workspace_id,year_number,dept_code,1)
    on conflict(workspace_id,period_year,department_code) do update
      set last_value=public.employment_contract_number_sequences.last_value+1
    returning last_value into sequence_number;
  reference_number := format('BTNR/%s/%s/%s',dept_code,year_number,lpad(sequence_number::text,5,'0'));
  insert into public.employment_contracts(
    employee_id,workspace_id,contract_number,title,starts_on,ends_on,salary_amount,currency_code,status,
    workflow_status,contract_date,employment_type,work_arrangement,work_location,weekly_hours,
    probation_starts_on,probation_ends_on,scope_of_work,responsibilities,benefits,special_terms,
    notice_period_days,payment_frequency,pension_eligible,signatory_employee_id,template_id,updated_by,
    duration_type,compensation_model,payment_terms,confidentiality_terms,intellectual_property_terms,termination_conditions,renewal_terms
  ) values (
    employee_row.id,employee_row.workspace_id,reference_number,trim(p_payload->>'title'),
    coalesce(nullif(p_payload->>'starts_on','')::date,employee_row.hire_date),nullif(p_payload->>'ends_on','')::date,
    nullif(p_payload->>'salary_amount','')::numeric,coalesce(nullif(p_payload->>'currency_code',''),'ETB'),'draft'::public.approval_status,
    'draft',coalesce(nullif(p_payload->>'contract_date','')::date,(now() at time zone 'Africa/Addis_Ababa')::date),
    coalesce(nullif(p_payload->>'employment_type',''),employee_row.employment_type,'full_time'),
    coalesce(nullif(p_payload->>'work_arrangement',''),'onsite'),nullif(trim(p_payload->>'work_location'),''),
    coalesce(nullif(p_payload->>'weekly_hours','')::numeric,employee_row.work_hours_per_day*employee_row.work_days_per_week,40),
    nullif(p_payload->>'probation_starts_on','')::date,nullif(p_payload->>'probation_ends_on','')::date,
    nullif(trim(p_payload->>'scope_of_work'),''),nullif(trim(p_payload->>'responsibilities'),''),
    coalesce(p_payload->'benefits','[]'::jsonb),nullif(trim(p_payload->>'special_terms'),''),
    nullif(p_payload->>'notice_period_days','')::integer,coalesce(nullif(p_payload->>'payment_frequency',''),'monthly'),
    coalesce((p_payload->>'pension_eligible')::boolean,true),
    nullif(p_payload->>'signatory_employee_id','')::uuid,nullif(p_payload->>'template_id','')::uuid,auth.uid(),
    coalesce(nullif(p_payload->>'duration_type',''),'permanent'),coalesce(nullif(p_payload->>'compensation_model',''),'fixed_monthly'),
    nullif(trim(p_payload->>'payment_terms'),''),nullif(trim(p_payload->>'confidentiality_terms'),''),
    nullif(trim(p_payload->>'intellectual_property_terms'),''),nullif(trim(p_payload->>'termination_conditions'),''),nullif(trim(p_payload->>'renewal_terms'),'')
  ) returning * into new_row;
  return private.employment_contract_json(new_row);
end;
$$;

create or replace function public.list_employment_contracts(
  p_workspace_id uuid,p_page integer default 1,p_page_size integer default 25,p_search text default null,p_status text default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare page_value integer := greatest(coalesce(p_page,1),1); size_value integer := least(greatest(coalesce(p_page_size,25),10),100); can_read_all boolean;
begin
  can_read_all := private.has_permission('employment.contract.read_all',p_workspace_id)
    or private.has_permission('employment.contract.manage',p_workspace_id)
    or private.has_permission('hr.read',p_workspace_id) or private.has_permission('hr.manage',p_workspace_id);
  if auth.uid() is null or (not can_read_all and not private.has_permission('employment.contract.read_self',p_workspace_id)) then
    raise exception 'Employment agreement access is required.' using errcode='42501'; end if;
  return (
    with filtered as (
      select agreement.*,employee.first_name,employee.last_name,employee.employee_number,
        department.name department_name,position.title position_title
      from public.employment_contracts agreement
      join public.employees employee on employee.id=agreement.employee_id
      left join public.departments department on department.id=employee.department_id
      left join public.positions position on position.id=employee.position_id
      where agreement.workspace_id=p_workspace_id
        and (can_read_all or private.owns_employee(agreement.employee_id))
        and (p_status is null or agreement.workflow_status=p_status)
        and (nullif(trim(p_search),'') is null or agreement.contract_number ilike '%'||trim(p_search)||'%'
          or agreement.title ilike '%'||trim(p_search)||'%' or employee.first_name ilike '%'||trim(p_search)||'%'
          or employee.last_name ilike '%'||trim(p_search)||'%' or employee.employee_number ilike '%'||trim(p_search)||'%')
    ), page_rows as (
      select * from filtered order by updated_at desc,id desc offset (page_value-1)*size_value limit size_value
    )
    select jsonb_build_object(
      'rows',coalesce((select jsonb_agg(case when private.owns_employee(page_rows.employee_id)
        or private.has_permission('employment.compensation.read',p_workspace_id)
        or private.has_permission('employment.compensation.manage',p_workspace_id)
        or private.has_permission('payroll.manage',p_workspace_id)
        or private.has_permission('hr.manage',p_workspace_id)
        then to_jsonb(page_rows) else to_jsonb(page_rows)-'salary_amount' end
        order by page_rows.updated_at desc,page_rows.id desc) from page_rows),'[]'::jsonb),
      'total',(select count(*) from filtered),'page',page_value,'page_size',size_value
    )
  );
end;
$$;

create or replace function public.get_employment_contract(p_contract_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; employee_row public.employees%rowtype;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id;
  if agreement.id is null then raise exception 'Employment agreement not found.' using errcode='P0002'; end if;
  if not (private.owns_employee(agreement.employee_id) or private.has_permission('employment.contract.read_all',agreement.workspace_id)
    or private.has_permission('employment.contract.manage',agreement.workspace_id) or private.has_permission('hr.read',agreement.workspace_id)
    or private.has_permission('hr.manage',agreement.workspace_id)
    or private.has_permission('employment.contract.sign',agreement.workspace_id)
    or exists(select 1 from public.employees signer where signer.id=agreement.signatory_employee_id and signer.profile_id=auth.uid())) then
    raise exception 'You do not have access to this employment agreement.' using errcode='42501'; end if;
  select * into employee_row from public.employees where id=agreement.employee_id;
  return jsonb_build_object('agreement',private.employment_contract_json(agreement),'employee',jsonb_build_object(
    'id',employee_row.id,'employee_number',employee_row.employee_number,
    'first_name',employee_row.first_name,'last_name',employee_row.last_name,
    'work_email',employee_row.work_email,'hire_date',employee_row.hire_date,
    'employment_status',employee_row.employment_status,'department_id',employee_row.department_id,
    'department_name',(select department.name from public.departments department where department.id=employee_row.department_id),
    'position_id',employee_row.position_id,'position_title',(select position.title from public.positions position where position.id=employee_row.position_id),
    'manager_id',employee_row.manager_id));
end;
$$;

create or replace function public.get_employment_amendments(p_contract_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; can_read_compensation boolean;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id;
  if agreement.id is null or not (private.owns_employee(agreement.employee_id)
    or private.has_permission('employment.contract.read_all',agreement.workspace_id)
    or private.has_permission('employment.contract.manage',agreement.workspace_id)
    or private.has_permission('hr.read',agreement.workspace_id)
    or private.has_permission('hr.manage',agreement.workspace_id)) then
    raise exception 'Employment agreement access is required.' using errcode='42501'; end if;
  can_read_compensation := private.owns_employee(agreement.employee_id)
    or private.has_permission('employment.compensation.read',agreement.workspace_id)
    or private.has_permission('employment.compensation.manage',agreement.workspace_id)
    or private.has_permission('payroll.manage',agreement.workspace_id)
    or private.has_permission('hr.manage',agreement.workspace_id);
  return coalesce((
    select jsonb_agg(case when can_read_compensation then to_jsonb(amendment)
      else to_jsonb(amendment)-'proposed_changes' end order by amendment.effective_on desc)
    from public.employment_contract_amendments amendment where amendment.contract_id=p_contract_id
  ),'[]'::jsonb);
end;
$$;

create or replace function public.save_employment_contract_draft(p_contract_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_row public.employment_contracts%rowtype; saved_row public.employment_contracts%rowtype;
begin
  select * into current_row from public.employment_contracts where id=p_contract_id for update;
  if current_row.id is null or current_row.workflow_status <> 'draft'
    or not (private.has_permission('employment.contract.manage',current_row.workspace_id) or private.has_permission('hr.manage',current_row.workspace_id)) then
    raise exception 'Only authorized staff can edit a draft agreement.' using errcode='42501'; end if;
  if nullif(p_payload->>'salary_amount','') is not null and not (private.has_permission('employment.compensation.manage',current_row.workspace_id) or private.has_permission('hr.manage',current_row.workspace_id)) then
    raise exception 'Compensation management access is required to change salary terms.' using errcode='42501'; end if;
  if coalesce(trim(p_payload->>'title'),'')='' then raise exception 'Contract title is required.' using errcode='22023'; end if;
  update public.employment_contracts set
    title=trim(p_payload->>'title'), starts_on=coalesce(nullif(p_payload->>'starts_on','')::date,starts_on),
    ends_on=nullif(p_payload->>'ends_on','')::date, salary_amount=nullif(p_payload->>'salary_amount','')::numeric,
    currency_code=coalesce(nullif(p_payload->>'currency_code',''),currency_code),
    employment_type=coalesce(nullif(p_payload->>'employment_type',''),employment_type),
    work_arrangement=coalesce(nullif(p_payload->>'work_arrangement',''),work_arrangement),
    work_location=nullif(trim(p_payload->>'work_location'),''), weekly_hours=coalesce(nullif(p_payload->>'weekly_hours','')::numeric,weekly_hours),
    probation_starts_on=nullif(p_payload->>'probation_starts_on','')::date, probation_ends_on=nullif(p_payload->>'probation_ends_on','')::date,
    scope_of_work=nullif(trim(p_payload->>'scope_of_work'),''), responsibilities=nullif(trim(p_payload->>'responsibilities'),''),
    benefits=coalesce(p_payload->'benefits','[]'::jsonb), special_terms=nullif(trim(p_payload->>'special_terms'),''),
    notice_period_days=nullif(p_payload->>'notice_period_days','')::integer,
    payment_frequency=coalesce(nullif(p_payload->>'payment_frequency',''),payment_frequency),
    pension_eligible=coalesce((p_payload->>'pension_eligible')::boolean,pension_eligible),
    signatory_employee_id=nullif(p_payload->>'signatory_employee_id','')::uuid,
    template_id=nullif(p_payload->>'template_id','')::uuid,
    duration_type=coalesce(nullif(p_payload->>'duration_type',''),duration_type),
    compensation_model=coalesce(nullif(p_payload->>'compensation_model',''),compensation_model),
    payment_terms=nullif(trim(p_payload->>'payment_terms'),''),
    confidentiality_terms=nullif(trim(p_payload->>'confidentiality_terms'),''),
    intellectual_property_terms=nullif(trim(p_payload->>'intellectual_property_terms'),''),
    termination_conditions=nullif(trim(p_payload->>'termination_conditions'),''),
    renewal_terms=nullif(trim(p_payload->>'renewal_terms'),''),
    updated_by=auth.uid(),updated_at=now()
  where id=p_contract_id returning * into saved_row;
  return private.employment_contract_json(saved_row);
end;
$$;

create or replace function public.transition_employment_contract(p_contract_id uuid,p_action text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare row_value public.employment_contracts%rowtype; employee_profile uuid; next_workflow text; next_legacy public.approval_status;
  renewal jsonb; renewal_id uuid;
begin
  select * into row_value from public.employment_contracts where id=p_contract_id for update;
  if row_value.id is null then raise exception 'Employment agreement not found.' using errcode='P0002'; end if;
  if p_action='submit' then
    if not (private.has_permission('employment.contract.manage',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status<>'draft' then raise exception 'This draft cannot be submitted.' using errcode='42501'; end if;
    if row_value.scope_of_work is null or row_value.responsibilities is null then raise exception 'Add scope of work and responsibilities before review.' using errcode='22023'; end if;
    next_workflow:='in_review'; next_legacy:='submitted';
  elsif p_action='approve' then
    if not private.has_permission('employment.contract.approve',row_value.workspace_id) or row_value.workflow_status<>'in_review' then raise exception 'Approval access is required and the agreement must be under review.' using errcode='42501'; end if;
    next_workflow:='approved'; next_legacy:='approved';
  elsif p_action='publish' then
    if not private.has_permission('employment.contract.publish',row_value.workspace_id) or row_value.workflow_status<>'approved' then raise exception 'Publish access is required and the agreement must be approved.' using errcode='42501'; end if;
    if row_value.generated_pdf_path is null or row_value.generated_docx_path is null then raise exception 'Generate and save the final Word and PDF before publishing.' using errcode='22023'; end if;
    next_workflow:='published'; next_legacy:='approved';
  elsif p_action='sign' then
    if row_value.workflow_status<>'published' then raise exception 'Only a published agreement can be signed.' using errcode='22023'; end if;
    select profile_id into employee_profile from public.employees where id=row_value.signatory_employee_id;
    if (employee_profile is null or employee_profile<>auth.uid()) and not private.has_permission('employment.contract.sign',row_value.workspace_id) then raise exception 'Only the assigned signatory or an authorized signer can record this signature.' using errcode='42501'; end if;
    if nullif(trim(p_reason),'') is null then raise exception 'A signature confirmation note is required.' using errcode='22023'; end if;
    next_workflow:='signed'; next_legacy:='approved';
  elsif p_action='activate' then
    if not (private.has_permission('employment.contract.manage',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status not in ('signed','suspended') then raise exception 'Only an authorized HR user can activate a signed or suspended agreement.' using errcode='42501'; end if;
    next_workflow:='active'; next_legacy:='approved';
  elsif p_action='suspend' then
    if not (private.has_permission('employment.contract.archive',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status<>'active' then raise exception 'Only an active agreement can be suspended.' using errcode='42501'; end if;
    if nullif(trim(p_reason),'') is null then raise exception 'Enter a reason for suspending the agreement.' using errcode='22023'; end if;
    next_workflow:='suspended'; next_legacy:='approved';
  elsif p_action='complete' then
    if not (private.has_permission('employment.contract.archive',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status not in ('signed','active','expired') then raise exception 'Only an executed agreement may be marked completed.' using errcode='42501'; end if;
    next_workflow:='completed'; next_legacy:='cancelled';
  elsif p_action='renew' then
    if not (private.has_permission('employment.contract.manage',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status not in ('signed','active','expiring','expired') then raise exception 'Only an executed agreement can be renewed.' using errcode='42501'; end if;
    if row_value.ends_on is not null and row_value.ends_on < (now() at time zone 'Africa/Addis_Ababa')::date then
      raise exception 'Set a new renewal start date by creating an agreement draft from the register.' using errcode='22023';
    end if;
    update public.employment_contracts set workflow_status='renewed',status='cancelled',updated_by=auth.uid(),updated_at=now() where id=row_value.id returning * into row_value;
    renewal := public.create_employment_contract_draft(row_value.employee_id,jsonb_build_object(
      'title',row_value.title||' (Renewal)','starts_on',coalesce(row_value.ends_on+1,(now() at time zone 'Africa/Addis_Ababa')::date),
      'ends_on',row_value.ends_on,'salary_amount',row_value.salary_amount,'currency_code',row_value.currency_code,
      'employment_type',row_value.employment_type,'work_arrangement',row_value.work_arrangement,'work_location',row_value.work_location,
      'weekly_hours',row_value.weekly_hours,'scope_of_work',row_value.scope_of_work,'responsibilities',row_value.responsibilities,
      'benefits',row_value.benefits,'special_terms',row_value.special_terms,'notice_period_days',row_value.notice_period_days,
      'payment_frequency',row_value.payment_frequency,'pension_eligible',row_value.pension_eligible,
      'signatory_employee_id',row_value.signatory_employee_id,'duration_type',row_value.duration_type,
      'compensation_model',row_value.compensation_model,'payment_terms',row_value.payment_terms,
      'confidentiality_terms',row_value.confidentiality_terms,'intellectual_property_terms',row_value.intellectual_property_terms,
      'termination_conditions',row_value.termination_conditions,'renewal_terms',row_value.renewal_terms
    ));
    renewal_id := (renewal->>'id')::uuid;
    update public.employment_contracts set source_contract_id=row_value.id where id=renewal_id;
    return jsonb_build_object('renewed_agreement',private.employment_contract_json(row_value),'new_agreement',renewal);
  elsif p_action='terminate' then
    if not (private.has_permission('employment.contract.archive',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) or row_value.workflow_status not in ('signed','active','expired') then raise exception 'Archive permission and an executed agreement are required.' using errcode='42501'; end if;
    if nullif(trim(p_reason),'') is null then raise exception 'Enter a reason for ending the agreement.' using errcode='22023'; end if;
    next_workflow:='terminated'; next_legacy:='cancelled';
  elsif p_action='archive' then
    if not private.has_permission('employment.contract.archive',row_value.workspace_id) or row_value.workflow_status not in ('draft','in_review','approved','published','cancelled','terminated','completed','renewed','expired') then raise exception 'This agreement cannot be archived.' using errcode='42501'; end if;
    next_workflow:='archived'; next_legacy:='cancelled';
  else raise exception 'Unsupported agreement action.' using errcode='22023';
  end if;
  update public.employment_contracts set workflow_status=next_workflow,status=next_legacy,
    approved_by=case when p_action='approve' then auth.uid() else approved_by end,
    approved_at=case when p_action='approve' then now() else approved_at end,
    published_by=case when p_action='publish' then auth.uid() else published_by end,
    published_at=case when p_action='publish' then now() else published_at end,
    signed_by=case when p_action='sign' then auth.uid() else signed_by end,
    signed_at=case when p_action='sign' then now() else signed_at end,
    signature_method=case when p_action='sign' then 'signatory_acknowledgement' else signature_method end,
    signature_note=case when p_action='sign' then trim(p_reason) else signature_note end,
    terminated_at=case when p_action='terminate' then now() else terminated_at end,
    termination_reason=case when p_action='terminate' then trim(p_reason) else termination_reason end,
    updated_by=auth.uid(),updated_at=now()
  where id=p_contract_id returning * into row_value;
  return private.employment_contract_json(row_value);
end;
$$;

create or replace function public.delete_employment_contract_draft(p_contract_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare row_value public.employment_contracts%rowtype;
begin
  select * into row_value from public.employment_contracts where id=p_contract_id for update;
  if row_value.id is null or row_value.workflow_status<>'draft'
    or not (private.has_permission('employment.contract.manage',row_value.workspace_id) or private.has_permission('hr.manage',row_value.workspace_id)) then
    raise exception 'Only authorized staff can delete draft agreements.' using errcode='42501'; end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(row_value.workspace_id,auth.uid(),'employment_contract',row_value.id,'employment_contract.deleted',jsonb_build_object('contract_number',row_value.contract_number));
  delete from public.employment_contracts where id=row_value.id;
  return true;
end;
$$;

create or replace function public.create_employment_deliverable_task(
  p_employee_id uuid,p_contract_id uuid,p_title text,p_description text,p_due_on date,p_project_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare employee_row public.employees%rowtype; agreement public.employment_contracts%rowtype; deliverable public.employment_deliverables%rowtype; task_id_value uuid;
begin
  select * into employee_row from public.employees where id=p_employee_id;
  select * into agreement from public.employment_contracts where id=p_contract_id;
  if employee_row.id is null or agreement.id is null or agreement.employee_id<>employee_row.id or agreement.workspace_id<>employee_row.workspace_id
    or agreement.workflow_status not in ('published','signed','active')
    or not (private.has_permission('employment.deliverable.manage',employee_row.workspace_id) or private.has_permission('hr.manage',employee_row.workspace_id)) then
    raise exception 'A published or active agreement and deliverable management access are required.' using errcode='42501'; end if;
  if nullif(trim(p_title),'') is null then raise exception 'Deliverable title is required.' using errcode='22023'; end if;
  insert into public.employment_deliverables(workspace_id,employee_id,contract_id,title,description,due_on,project_id,created_by)
    values(employee_row.workspace_id,employee_row.id,agreement.id,trim(p_title),nullif(trim(p_description),''),p_due_on,p_project_id,auth.uid()) returning * into deliverable;
  insert into public.tasks(workspace_id,project_id,department_id,title,description,due_on,created_by,employment_deliverable_id)
    values(employee_row.workspace_id,p_project_id,(select department_id from public.employees where id=employee_row.id),trim(p_title),nullif(trim(p_description),''),p_due_on,auth.uid(),deliverable.id)
    returning id into task_id_value;
  insert into public.task_assignees(task_id,employee_id) values(task_id_value,employee_row.id) on conflict do nothing;
  update public.employment_deliverables set task_id=task_id_value where id=deliverable.id returning * into deliverable;
  return jsonb_build_object('deliverable',to_jsonb(deliverable),'task_id',task_id_value);
end;
$$;

create or replace function public.create_employment_contract_amendment(
  p_contract_id uuid,p_effective_on date,p_amendment_type text,p_reason text,p_proposed_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; next_value bigint; amendment_row public.employment_contract_amendments%rowtype;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id for update;
  if agreement.id is null or agreement.workflow_status not in ('signed','active','expired')
    or not (private.has_permission('employment.contract.manage',agreement.workspace_id) or private.has_permission('hr.manage',agreement.workspace_id)) then
    raise exception 'An authorized user and an executed agreement are required to create an amendment.' using errcode='42501'; end if;
  if p_effective_on is null or nullif(trim(p_reason),'') is null or jsonb_typeof(p_proposed_changes) is distinct from 'object'
    or p_amendment_type not in ('compensation','role','department','scope','schedule','benefits','term','other') then
    raise exception 'Amendment date, type, reason, and changes are required.' using errcode='22023'; end if;
  insert into public.employment_amendment_number_sequences(contract_id,last_value) values(p_contract_id,1)
    on conflict(contract_id) do update set last_value=public.employment_amendment_number_sequences.last_value+1 returning last_value into next_value;
  insert into public.employment_contract_amendments(workspace_id,contract_id,amendment_number,effective_on,amendment_type,reason,proposed_changes,status,requested_by)
    values(agreement.workspace_id,agreement.id,agreement.contract_number||'-A'||lpad(next_value::text,3,'0'),p_effective_on,p_amendment_type,left(trim(p_reason),3000),p_proposed_changes,'draft',auth.uid()) returning * into amendment_row;
  return to_jsonb(amendment_row);
end;
$$;

create or replace function public.transition_employment_contract_amendment(p_amendment_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare amendment public.employment_contract_amendments%rowtype; agreement public.employment_contracts%rowtype; payload jsonb; new_contract jsonb; new_contract_id uuid;
begin
  select * into amendment from public.employment_contract_amendments where id=p_amendment_id for update;
  if amendment.id is null then raise exception 'Amendment not found.' using errcode='P0002'; end if;
  select * into agreement from public.employment_contracts where id=amendment.contract_id;
  if p_action='submit' then
    if amendment.status<>'draft' or not (private.has_permission('employment.contract.manage',amendment.workspace_id) or private.has_permission('hr.manage',amendment.workspace_id)) then raise exception 'Draft amendment management access is required.' using errcode='42501'; end if;
    update public.employment_contract_amendments set status='submitted',updated_at=now() where id=amendment.id returning * into amendment;
  elsif p_action='approve' then
    if amendment.status<>'submitted' or not private.has_permission('employment.contract.approve',amendment.workspace_id) then raise exception 'Submitted amendment and approval permission are required.' using errcode='42501'; end if;
    update public.employment_contract_amendments set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=amendment.id returning * into amendment;
  elsif p_action='apply' then
    if amendment.status<>'approved' or not (private.has_permission('employment.contract.manage',amendment.workspace_id) or private.has_permission('hr.manage',amendment.workspace_id)) then raise exception 'Only approved amendments may be applied.' using errcode='42501'; end if;
    payload := jsonb_build_object(
      'title',agreement.title||' (Amended)', 'starts_on',amendment.effective_on,
      'ends_on',agreement.ends_on,'salary_amount',agreement.salary_amount,'currency_code',agreement.currency_code,
      'employment_type',agreement.employment_type,'work_arrangement',agreement.work_arrangement,'work_location',agreement.work_location,
      'weekly_hours',agreement.weekly_hours,'probation_starts_on',agreement.probation_starts_on,'probation_ends_on',agreement.probation_ends_on,
      'scope_of_work',agreement.scope_of_work,'responsibilities',agreement.responsibilities,'benefits',agreement.benefits,
      'special_terms',agreement.special_terms,'notice_period_days',agreement.notice_period_days,'payment_frequency',agreement.payment_frequency,
      'pension_eligible',agreement.pension_eligible,'signatory_employee_id',agreement.signatory_employee_id,
      'duration_type',agreement.duration_type,'compensation_model',agreement.compensation_model,'payment_terms',agreement.payment_terms,
      'confidentiality_terms',agreement.confidentiality_terms,'intellectual_property_terms',agreement.intellectual_property_terms,
      'termination_conditions',agreement.termination_conditions,'renewal_terms',agreement.renewal_terms
    ) || amendment.proposed_changes;
    new_contract := public.create_employment_contract_draft(agreement.employee_id,payload);
    new_contract_id := (new_contract->>'id')::uuid;
    update public.employment_contracts set source_contract_id=agreement.id where id=new_contract_id;
    update public.employment_contract_amendments set status='applied',updated_at=now() where id=amendment.id returning * into amendment;
    insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
      values(amendment.workspace_id,auth.uid(),'employment_contract_amendment',amendment.id,'employment.contract.amendment.applied',jsonb_build_object('new_contract_id',new_contract_id,'effective_on',amendment.effective_on));
    return jsonb_build_object('amendment',to_jsonb(amendment),'new_agreement',new_contract);
  elsif p_action='cancel' then
    if amendment.status not in ('draft','submitted') or not (private.has_permission('employment.contract.manage',amendment.workspace_id) or private.has_permission('hr.manage',amendment.workspace_id)) then raise exception 'This amendment cannot be cancelled.' using errcode='42501'; end if;
    update public.employment_contract_amendments set status='cancelled',updated_at=now() where id=amendment.id returning * into amendment;
  else raise exception 'Unsupported amendment action.' using errcode='22023'; end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(amendment.workspace_id,auth.uid(),'employment_contract_amendment',amendment.id,'employment.contract.amendment.'||p_action,jsonb_build_object('contract_id',amendment.contract_id,'effective_on',amendment.effective_on));
  return to_jsonb(amendment);
end;
$$;

create or replace function public.transition_employment_commission_rule(p_rule_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rule_row public.employment_commission_rules%rowtype; next_status text;
begin
  select * into rule_row from public.employment_commission_rules where id=p_rule_id for update;
  if rule_row.id is null or not private.has_permission('employment.commission.manage',rule_row.workspace_id) then
    raise exception 'Commission rule access is required.' using errcode='42501';
  end if;
  if p_action='activate' and rule_row.status in ('draft','inactive') then next_status:='active';
  elsif p_action='deactivate' and rule_row.status='active' then next_status:='inactive';
  elsif p_action='archive' and rule_row.status in ('draft','inactive') then next_status:='archived';
  else raise exception 'This commission rule cannot be changed by that action.' using errcode='22023'; end if;
  update public.employment_commission_rules set status=next_status,updated_at=now() where id=rule_row.id returning * into rule_row;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(rule_row.workspace_id,auth.uid(),'employment_commission_rule',rule_row.id,'employment.commission_rule.'||p_action,jsonb_build_object('status',next_status));
  return to_jsonb(rule_row);
end;
$$;

create or replace function public.transition_employment_commission_entry(p_entry_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare entry_row public.employment_commission_entries%rowtype;
begin
  select * into entry_row from public.employment_commission_entries where id=p_entry_id for update;
  if entry_row.id is null or not private.has_permission('employment.commission.manage',entry_row.workspace_id) then
    raise exception 'Commission management access is required.' using errcode='42501';
  end if;
  if p_action='approve' and entry_row.status='pending' then
    update public.employment_commission_entries set status='approved',approved_by=auth.uid(),approved_at=now(),updated_at=now() where id=entry_row.id returning * into entry_row;
  elsif p_action='reject' and entry_row.status='pending' then
    update public.employment_commission_entries set status='rejected',updated_at=now() where id=entry_row.id returning * into entry_row;
  elsif p_action='reverse' and entry_row.status='paid' then
    update public.employment_commission_entries set status='reversed',updated_at=now() where id=entry_row.id returning * into entry_row;
  else raise exception 'This commission cannot be changed by that action.' using errcode='22023'; end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(entry_row.workspace_id,auth.uid(),'employment_commission_entry',entry_row.id,'employment.commission.'||p_action,jsonb_build_object('employee_id',entry_row.employee_id,'amount',entry_row.amount));
  return to_jsonb(entry_row);
end;
$$;

create or replace function public.transition_employment_deliverable(p_deliverable_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare deliverable public.employment_deliverables%rowtype; manager_access boolean;
begin
  select * into deliverable from public.employment_deliverables where id=p_deliverable_id for update;
  if deliverable.id is null then raise exception 'Deliverable not found.' using errcode='P0002'; end if;
  manager_access := private.has_permission('employment.deliverable.manage',deliverable.workspace_id) or private.has_permission('hr.manage',deliverable.workspace_id);
  if p_action in ('start','submit') then
    if not private.owns_employee(deliverable.employee_id) then raise exception 'Only the assigned employee can update deliverable progress.' using errcode='42501'; end if;
    if p_action='start' and deliverable.status in ('not_started','revision_required') then
      update public.employment_deliverables set status='in_progress',completion_percentage=greatest(completion_percentage,10),updated_at=now() where id=deliverable.id returning * into deliverable;
    elsif p_action='submit' and deliverable.status in ('not_started','in_progress','revision_required') then
      update public.employment_deliverables set status='submitted',completion_percentage=100,submitted_at=now(),submitted_by=auth.uid(),updated_at=now() where id=deliverable.id returning * into deliverable;
    else raise exception 'This deliverable cannot move to that state.' using errcode='22023'; end if;
  elsif p_action='review' then
    if not manager_access or deliverable.status<>'submitted' then raise exception 'A submitted deliverable and reviewer access are required.' using errcode='42501'; end if;
    update public.employment_deliverables set status='under_review',updated_at=now() where id=deliverable.id returning * into deliverable;
  elsif p_action='accept' then
    if not manager_access or deliverable.status not in ('submitted','under_review') then raise exception 'A submitted deliverable and reviewer access are required.' using errcode='42501'; end if;
    update public.employment_deliverables set status='accepted',accepted_by=auth.uid(),accepted_at=now(),completed_at=now(),completion_percentage=100,updated_at=now() where id=deliverable.id returning * into deliverable;
  elsif p_action='revise' then
    if not manager_access or deliverable.status not in ('submitted','under_review') then raise exception 'A submitted deliverable and reviewer access are required.' using errcode='42501'; end if;
    update public.employment_deliverables set status='revision_required',updated_at=now() where id=deliverable.id returning * into deliverable;
  else raise exception 'Unsupported deliverable action.' using errcode='22023'; end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(deliverable.workspace_id,auth.uid(),'employment_deliverable',deliverable.id,'employment.deliverable.'||p_action,jsonb_build_object('employee_id',deliverable.employee_id,'status',deliverable.status));
  return to_jsonb(deliverable);
end;
$$;

create or replace function public.save_employment_performance_review(p_review_id uuid,p_period_start date,p_period_end date,p_summary text,p_next_review_on date,p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare review_row public.employment_performance_reviews%rowtype; total_weight numeric; item_count integer;
begin
  select * into review_row from public.employment_performance_reviews where id=p_review_id for update;
  if review_row.id is null or review_row.status<>'draft'
    or not (private.has_permission('employment.performance.manage',review_row.workspace_id) or private.has_permission('kpi.review',review_row.workspace_id)) then
    raise exception 'Only an authorized reviewer can update a draft review.' using errcode='42501';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start or jsonb_typeof(p_items)<>'array' then
    raise exception 'Review period and criteria are invalid.' using errcode='22023';
  end if;
  select count(*),sum((item->>'weight')::numeric) into item_count,total_weight from jsonb_array_elements(p_items) as items(item);
  if item_count not between 1 and 20 or abs(coalesce(total_weight,0)-100)>0.01
    or exists(select 1 from jsonb_array_elements(p_items) as items(item) where coalesce(trim(item->>'criterion'),'')='' or nullif(item->>'target_value','') is null or nullif(item->>'actual_value','') is null or nullif(item->>'weight','') is null or (item->>'weight')::numeric<=0 or (item->>'weight')::numeric>100 or coalesce(item->>'measurement_method','higher_is_better') not in ('higher_is_better','lower_is_better','binary')) then
    raise exception 'Review criteria need measurable targets and actuals, with weights totaling 100 percent.' using errcode='22023';
  end if;
  update public.employment_performance_reviews set period_start=p_period_start,period_end=p_period_end,
    summary=nullif(left(trim(coalesce(p_summary,'')),4000),''),next_review_on=p_next_review_on,updated_at=now()
    where id=review_row.id returning * into review_row;
  delete from public.employment_performance_review_items where review_id=review_row.id;
  insert into public.employment_performance_review_items(review_id,kpi_id,deliverable_id,criterion,measurement_method,baseline_value,target_value,actual_value,weight,measurement_frequency,data_source,evidence,reviewer_comment)
  select review_row.id,item.kpi_id,item.deliverable_id,item.criterion,coalesce(item.measurement_method,'higher_is_better'),item.baseline_value,item.target_value,item.actual_value,item.weight,coalesce(item.measurement_frequency,'monthly'),item.data_source,item.evidence,item.reviewer_comment
  from jsonb_to_recordset(p_items) as item(criterion text,measurement_method text,baseline_value numeric,target_value numeric,actual_value numeric,weight numeric,measurement_frequency text,data_source text,kpi_id uuid,deliverable_id uuid,evidence text,reviewer_comment text);
  return to_jsonb(review_row);
end;
$$;

create or replace function public.create_employment_performance_review(p_contract_id uuid,p_period_start date,p_period_end date,p_next_review_on date,p_summary text,p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare agreement public.employment_contracts%rowtype; review_row public.employment_performance_reviews%rowtype; item_count integer; total_weight numeric;
begin
  select * into agreement from public.employment_contracts where id=p_contract_id for share;
  if agreement.id is null or agreement.workflow_status not in ('signed','active','expiring','suspended')
    or not (private.has_permission('employment.performance.manage',agreement.workspace_id) or private.has_permission('kpi.review',agreement.workspace_id)) then
    raise exception 'An executed agreement and performance review access are required.' using errcode='42501';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start or jsonb_typeof(p_items)<>'array' then
    raise exception 'Review period and criteria are invalid.' using errcode='22023';
  end if;
  select count(*),sum((item->>'weight')::numeric) into item_count,total_weight from jsonb_array_elements(p_items) as items(item);
  if item_count not between 1 and 20 or abs(coalesce(total_weight,0)-100)>0.01
    or exists(select 1 from jsonb_array_elements(p_items) as items(item) where coalesce(trim(item->>'criterion'),'')='' or nullif(item->>'target_value','') is null or nullif(item->>'actual_value','') is null or nullif(item->>'weight','') is null or (item->>'weight')::numeric<=0 or (item->>'weight')::numeric>100 or coalesce(item->>'measurement_method','higher_is_better') not in ('higher_is_better','lower_is_better','binary') or coalesce(item->>'measurement_frequency','monthly') not in ('weekly','monthly','quarterly','annual')) then
    raise exception 'Review criteria need measurable targets and actuals, with weights totaling 100 percent.' using errcode='22023';
  end if;
  insert into public.employment_performance_reviews(workspace_id,employee_id,contract_id,period_start,period_end,reviewer_id,status,summary,next_review_on)
    values(agreement.workspace_id,agreement.employee_id,agreement.id,p_period_start,p_period_end,auth.uid(),'draft',nullif(left(trim(coalesce(p_summary,'')),4000),''),p_next_review_on)
    returning * into review_row;
  insert into public.employment_performance_review_items(review_id,kpi_id,deliverable_id,criterion,measurement_method,baseline_value,target_value,actual_value,weight,measurement_frequency,data_source,evidence,reviewer_comment)
  select review_row.id,item.kpi_id,item.deliverable_id,item.criterion,coalesce(item.measurement_method,'higher_is_better'),item.baseline_value,item.target_value,item.actual_value,item.weight,coalesce(item.measurement_frequency,'monthly'),item.data_source,item.evidence,item.reviewer_comment
  from jsonb_to_recordset(p_items) as item(criterion text,measurement_method text,baseline_value numeric,target_value numeric,actual_value numeric,weight numeric,measurement_frequency text,data_source text,kpi_id uuid,deliverable_id uuid,evidence text,reviewer_comment text);
  return jsonb_build_object('review',to_jsonb(review_row),'items',(select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at),'[]'::jsonb) from public.employment_performance_review_items item where item.review_id=review_row.id));
end;
$$;

create or replace function public.delete_employment_performance_review(p_review_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare review_row public.employment_performance_reviews%rowtype;
begin
  select * into review_row from public.employment_performance_reviews where id=p_review_id for update;
  if review_row.id is null or review_row.status<>'draft'
    or not (private.has_permission('employment.performance.manage',review_row.workspace_id) or private.has_permission('kpi.review',review_row.workspace_id)) then
    raise exception 'Only authorized staff can delete a draft review.' using errcode='42501';
  end if;
  delete from public.employment_performance_review_items where review_id=review_row.id;
  delete from public.employment_performance_reviews where id=review_row.id;
  return true;
end;
$$;

create or replace function private.freeze_employment_review_after_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('approved','acknowledged') and (to_jsonb(new)-array['updated_at','employee_comment','acknowledged_at','status']) is distinct from (to_jsonb(old)-array['updated_at','employee_comment','acknowledged_at','status']) then
    raise exception 'Approved performance reviews are immutable.' using errcode='42501';
  end if;
  if old.status in ('approved','acknowledged') and new.status not in ('approved','acknowledged') then raise exception 'Approved reviews cannot be reopened.' using errcode='42501'; end if;
  return new;
end;
$$;
revoke all on function private.freeze_employment_review_after_approval() from public, anon, authenticated;
drop trigger if exists freeze_employment_review_after_approval_before_update on public.employment_performance_reviews;
create trigger freeze_employment_review_after_approval_before_update before update on public.employment_performance_reviews for each row execute function private.freeze_employment_review_after_approval();

create or replace function public.approve_employment_performance_review(p_review_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare review_row public.employment_performance_reviews%rowtype; total_weight numeric; final_score numeric;
begin
  select * into review_row from public.employment_performance_reviews where id=p_review_id for update;
  if review_row.id is null or review_row.status<>'submitted' or not (private.has_permission('employment.performance.manage',review_row.workspace_id) or private.has_permission('kpi.review',review_row.workspace_id)) then raise exception 'Submitted review and performance review permission required.' using errcode='42501'; end if;
  select sum(weight),sum(weight*score)/nullif(sum(weight),0) into total_weight,final_score from public.employment_performance_review_items where review_id=review_row.id;
  if total_weight is null or total_weight=0 or exists(select 1 from public.employment_performance_review_items where review_id=review_row.id and score is null) then raise exception 'Every weighted criterion must have a score before approval.' using errcode='22023'; end if;
  update public.employment_performance_reviews set status='approved',weighted_score=round(final_score,2),approved_by=auth.uid(),approved_at=now(),snapshot=jsonb_build_object('review',to_jsonb(review_row),'items',(select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at),'[]'::jsonb) from public.employment_performance_review_items item where item.review_id=review_row.id)),updated_at=now() where id=review_row.id returning * into review_row;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload) values(review_row.workspace_id,auth.uid(),'employment_performance_review',review_row.id,'employment.performance.approved',jsonb_build_object('employee_id',review_row.employee_id,'weighted_score',review_row.weighted_score));
  insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id) select employee.profile_id,'EMPLOYMENT_PERFORMANCE_REVIEW','Performance review ready','Your performance review is ready to view.','employment_performance_review',review_row.id from public.employees employee where employee.id=review_row.employee_id and employee.profile_id is not null;
  return to_jsonb(review_row);
end;
$$;

create or replace function public.submit_employment_performance_review(p_review_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare review_row public.employment_performance_reviews%rowtype; total_weight numeric;
begin
  select * into review_row from public.employment_performance_reviews where id=p_review_id for update;
  if review_row.id is null or review_row.status<>'draft' or not (private.has_permission('employment.performance.manage',review_row.workspace_id) or private.has_permission('kpi.review',review_row.workspace_id)) then raise exception 'Draft review and performance access are required.' using errcode='42501'; end if;
  select sum(weight) into total_weight from public.employment_performance_review_items where review_id=review_row.id;
  if abs(coalesce(total_weight,0)-100)>0.01 or exists(select 1 from public.employment_performance_review_items where review_id=review_row.id and (score is null or target_value is null or actual_value is null)) then raise exception 'Add objective target and actual results for all criteria; weights must total 100.' using errcode='22023'; end if;
  update public.employment_performance_reviews set status='submitted',updated_at=now() where id=review_row.id returning * into review_row;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload) values(review_row.workspace_id,auth.uid(),'employment_performance_review',review_row.id,'employment.performance.submitted',jsonb_build_object('employee_id',review_row.employee_id,'period_start',review_row.period_start,'period_end',review_row.period_end));
  return to_jsonb(review_row);
end;
$$;

create or replace function public.acknowledge_employment_performance_review(p_review_id uuid,p_employee_comment text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare review_row public.employment_performance_reviews%rowtype;
begin
  select * into review_row from public.employment_performance_reviews where id=p_review_id for update;
  if review_row.id is null or review_row.status<>'approved' or not private.owns_employee(review_row.employee_id) then raise exception 'Only the reviewed employee can acknowledge an approved review.' using errcode='42501'; end if;
  update public.employment_performance_reviews set status='acknowledged',employee_comment=left(trim(coalesce(p_employee_comment,'')),4000),acknowledged_at=now(),updated_at=now() where id=review_row.id returning * into review_row;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload) values(review_row.workspace_id,auth.uid(),'employment_performance_review',review_row.id,'employment.performance.acknowledged',jsonb_build_object('employee_id',review_row.employee_id));
  return to_jsonb(review_row);
end;
$$;

create or replace function public.approve_employment_compensation_item(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.employment_compensation_items%rowtype;
begin
  select * into item from public.employment_compensation_items where id=p_item_id for update;
  if item.id is null or item.status<>'draft' or not (private.has_permission('employment.compensation.manage',item.workspace_id) or private.has_permission('hr.manage',item.workspace_id)) then raise exception 'Draft compensation item and compensation approval access are required.' using errcode='42501'; end if;
  if exists(select 1 from public.employment_compensation_items other where other.employee_id=item.employee_id and other.component_code=item.component_code and other.status='approved' and daterange(other.effective_from,coalesce(other.effective_to,'infinity'::date),'[]') && daterange(item.effective_from,coalesce(item.effective_to,'infinity'::date),'[]')) then raise exception 'An approved compensation item overlaps this effective period. Close the older period first.' using errcode='23514'; end if;
  update public.employment_compensation_items set status='approved',approved_by=auth.uid(),approved_at=now(),updated_at=now() where id=item.id returning * into item;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload) values(item.workspace_id,auth.uid(),'employment_compensation_item',item.id,'employment.compensation.approved',jsonb_build_object('employee_id',item.employee_id,'component_code',item.component_code,'effective_from',item.effective_from));
  return to_jsonb(item);
end;
$$;

create or replace function public.process_employment_contract_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare created_count integer := 0; reminder_count integer := 0; local_today date := (now() at time zone 'Africa/Addis_Ababa')::date;
begin
  update public.employment_contracts set workflow_status='expired',status='cancelled',updated_at=now()
  where workflow_status in ('signed','active') and ends_on < local_today;
  with due as (
    select agreement.id contract_id,agreement.workspace_id,agreement.contract_number,agreement.ends_on,
      employee.profile_id recipient_id,((agreement.ends_on-local_today)::text||'_DAY_EXPIRY') event_key
    from public.employment_contracts agreement join public.employees employee on employee.id=agreement.employee_id
    where agreement.workflow_status in ('signed','active') and (agreement.ends_on-local_today)=any(coalesce((select settings.contract_expiry_days from public.employment_reminder_settings settings where settings.workspace_id=agreement.workspace_id),array[30,14,7,1]::integer[]))
      and employee.profile_id is not null and employee.employment_status='active'
    union all
    select agreement.id,agreement.workspace_id,agreement.contract_number,agreement.probation_ends_on,
      employee.profile_id,((agreement.probation_ends_on-local_today)::text||'_DAY_PROBATION')
    from public.employment_contracts agreement join public.employees employee on employee.id=agreement.employee_id
    where agreement.workflow_status in ('signed','active') and (agreement.probation_ends_on-local_today)=any(coalesce((select settings.probation_end_days from public.employment_reminder_settings settings where settings.workspace_id=agreement.workspace_id),array[14,7,1]::integer[]))
      and employee.profile_id is not null and employee.employment_status='active'
  ), inserted as (
    insert into public.employment_notice_events(workspace_id,contract_id,recipient_id,event_key,scheduled_for)
    select workspace_id,contract_id,recipient_id,event_key,current_date from due
    on conflict do nothing returning contract_id,recipient_id,event_key
  )
  insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
  select inserted.recipient_id,'EMPLOYMENT_CONTRACT_REMINDER','Employment agreement reminder',
    'Agreement '||due.contract_number||' needs your attention.','employment_contract',inserted.contract_id
  from inserted join due on due.contract_id=inserted.contract_id and due.recipient_id=inserted.recipient_id and due.event_key=inserted.event_key;
  get diagnostics created_count = row_count;
  with due as (
    select deliverable.id,deliverable.contract_id,deliverable.workspace_id,deliverable.employee_id,deliverable.title,
      deliverable.due_on,((deliverable.due_on-local_today)::text||'_DAY_DELIVERABLE') event_key,employee.profile_id recipient_id
    from public.employment_deliverables deliverable
    join public.employees employee on employee.id=deliverable.employee_id
    where deliverable.status in ('not_started','in_progress','under_review','revision_required')
      and (deliverable.due_on-local_today)=any(coalesce((select settings.deliverable_due_days from public.employment_reminder_settings settings where settings.workspace_id=deliverable.workspace_id),array[7,3,1]::integer[]))
      and employee.employment_status='active' and employee.profile_id is not null
  ), inserted as (
    insert into public.employment_notice_events(workspace_id,contract_id,recipient_id,event_key,scheduled_for)
    select due.workspace_id,due.contract_id,due.recipient_id,due.event_key,local_today from due
    on conflict do nothing returning contract_id,recipient_id,event_key
  )
  insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
  select inserted.recipient_id,'EMPLOYMENT_DELIVERABLE_REMINDER','Contract deliverable due',
    'Deliverable "'||left(due.title,160)||'" is due '||case when due.due_on=local_today then 'today' else 'soon' end||'.',
    'employment_deliverable',due.id
  from inserted join due on due.contract_id=inserted.contract_id and due.recipient_id=inserted.recipient_id and due.event_key=inserted.event_key;
  get diagnostics reminder_count = row_count;
  created_count := created_count + reminder_count;
  with due as (
    select review.id review_id,review.workspace_id,review.contract_id,recipient.profile_id recipient_id,
      review.next_review_on,((review.next_review_on-local_today)::text||'_DAY_REVIEW') event_key
    from public.employment_performance_reviews review
    join public.employees employee on employee.id=review.employee_id
    cross join lateral (values (review.reviewer_id),(employee.profile_id)) recipient(profile_id)
    where review.status in ('draft','submitted') and review.next_review_on is not null and review.contract_id is not null
      and recipient.profile_id is not null
      and (review.next_review_on-local_today)=any(coalesce((select settings.review_due_days from public.employment_reminder_settings settings where settings.workspace_id=review.workspace_id),array[14,7,1]::integer[]))
  ), inserted as (
    insert into public.employment_review_notice_events(workspace_id,review_id,recipient_id,event_key,scheduled_for)
    select workspace_id,review_id,recipient_id,event_key,local_today from due
    on conflict do nothing returning review_id,recipient_id,event_key
  )
  insert into public.notifications(recipient_id,type,title,body,entity_type,entity_id)
  select inserted.recipient_id,'EMPLOYMENT_REVIEW_REMINDER','Performance review reminder',
    'A performance review is due '||case when due.next_review_on=local_today then 'today' else 'soon' end||'.',
    'employment_performance_review',inserted.review_id
  from inserted join due on due.review_id=inserted.review_id and due.recipient_id=inserted.recipient_id and due.event_key=inserted.event_key;
  get diagnostics reminder_count = row_count;
  created_count := created_count + reminder_count;
  return created_count;
end;
$$;

create or replace function private.audit_employment_record_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare workspace_value uuid; record_id uuid; action_value text; type_value text := tg_table_name;
begin
  if tg_table_name='employment_performance_review_items' then
    if tg_op='DELETE' then
      record_id := old.id;
      select workspace_id into workspace_value from public.employment_performance_reviews where id=old.review_id;
    else
      record_id := new.id;
      select workspace_id into workspace_value from public.employment_performance_reviews where id=new.review_id;
    end if;
    action_value:=case when tg_op='DELETE' then 'deleted' when tg_op='INSERT' then 'created' else 'updated' end;
  elsif tg_op='DELETE' then
    record_id:=old.id; workspace_value:=old.workspace_id; action_value:='deleted';
  else
    record_id:=new.id; workspace_value:=new.workspace_id; action_value:=case when tg_op='INSERT' then 'created' else 'updated' end;
  end if;
  insert into public.audit_events(workspace_id,actor_id,entity_type,entity_id,action,payload)
    values(workspace_value,auth.uid(),type_value,record_id,'employment.'||replace(type_value,'employment_','')||'.'||action_value,
      jsonb_build_object('record_id',record_id,'operation',tg_op));
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function private.audit_employment_record_change() from public,anon,authenticated;
do $$
declare table_name text;
begin
  foreach table_name in array array['employment_contract_amendments','employment_compensation_items','employment_commission_rules','employment_commission_entries','employment_deliverables','employment_performance_reviews','employment_performance_review_items','employment_contract_templates'] loop
    execute format('drop trigger if exists audit_%I_change on public.%I',table_name,table_name);
    execute format('create trigger audit_%I_change after insert or update or delete on public.%I for each row execute function private.audit_employment_record_change()',table_name,table_name);
  end loop;
end;
$$;

revoke all on function public.create_employment_contract_draft(uuid,jsonb) from public,anon;
revoke all on function public.list_employment_contracts(uuid,integer,integer,text,text) from public,anon;
revoke all on function public.get_employment_contract(uuid) from public,anon;
revoke all on function public.get_employment_amendments(uuid) from public,anon;
revoke all on function public.save_employment_contract_draft(uuid,jsonb) from public,anon;
revoke all on function public.transition_employment_contract(uuid,text,text) from public,anon;
revoke all on function public.delete_employment_contract_draft(uuid) from public,anon;
revoke all on function public.create_employment_deliverable_task(uuid,uuid,text,text,date,uuid) from public,anon;
revoke all on function public.create_employment_contract_amendment(uuid,date,text,text,jsonb) from public,anon;
revoke all on function public.transition_employment_contract_amendment(uuid,text) from public,anon;
revoke all on function public.transition_employment_commission_rule(uuid,text) from public,anon;
revoke all on function public.transition_employment_commission_entry(uuid,text) from public,anon;
revoke all on function public.transition_employment_deliverable(uuid,text) from public,anon;
revoke all on function public.approve_employment_performance_review(uuid) from public,anon;
revoke all on function public.submit_employment_performance_review(uuid) from public,anon;
revoke all on function public.acknowledge_employment_performance_review(uuid,text) from public,anon;
revoke all on function public.approve_employment_compensation_item(uuid) from public,anon;
revoke all on function public.save_employment_performance_review(uuid,date,date,text,date,jsonb) from public,anon;
revoke all on function public.create_employment_performance_review(uuid,date,date,date,text,jsonb) from public,anon;
revoke all on function public.delete_employment_performance_review(uuid) from public,anon;
revoke all on function public.process_employment_contract_reminders() from public,anon,authenticated;
grant execute on function public.create_employment_contract_draft(uuid,jsonb) to authenticated;
grant execute on function public.list_employment_contracts(uuid,integer,integer,text,text) to authenticated;
grant execute on function public.get_employment_contract(uuid) to authenticated;
grant execute on function public.get_employment_amendments(uuid) to authenticated;
grant execute on function public.save_employment_contract_draft(uuid,jsonb) to authenticated;
grant execute on function public.transition_employment_contract(uuid,text,text) to authenticated;
grant execute on function public.delete_employment_contract_draft(uuid) to authenticated;
grant execute on function public.create_employment_deliverable_task(uuid,uuid,text,text,date,uuid) to authenticated;
grant execute on function public.create_employment_contract_amendment(uuid,date,text,text,jsonb) to authenticated;
grant execute on function public.transition_employment_contract_amendment(uuid,text) to authenticated;
grant execute on function public.transition_employment_commission_rule(uuid,text) to authenticated;
grant execute on function public.transition_employment_commission_entry(uuid,text) to authenticated;
grant execute on function public.transition_employment_deliverable(uuid,text) to authenticated;
grant execute on function public.approve_employment_performance_review(uuid) to authenticated;
grant execute on function public.submit_employment_performance_review(uuid) to authenticated;
grant execute on function public.acknowledge_employment_performance_review(uuid,text) to authenticated;
grant execute on function public.approve_employment_compensation_item(uuid) to authenticated;
grant execute on function public.save_employment_performance_review(uuid,date,date,text,date,jsonb) to authenticated;
grant execute on function public.create_employment_performance_review(uuid,date,date,date,text,jsonb) to authenticated;
grant execute on function public.delete_employment_performance_review(uuid) to authenticated;

-- Replace legacy direct contract writes with draft-only writes; security-definer
-- workflows above preserve history and enforce the state machine.
drop policy if exists "hr manage employment contracts" on public.employment_contracts;
drop policy if exists "hr update employment contracts" on public.employment_contracts;
create policy "authorized staff create employment drafts" on public.employment_contracts for insert to authenticated
  with check (((select private.has_permission('employment.contract.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id))) and workflow_status='draft');
create policy "authorized staff update employment drafts" on public.employment_contracts for update to authenticated
  using (((select private.has_permission('employment.contract.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id))) and workflow_status='draft')
  with check (((select private.has_permission('employment.contract.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id))) and workflow_status='draft');
create policy "authorized staff delete employment drafts" on public.employment_contracts for delete to authenticated
  using (((select private.has_permission('employment.contract.manage',workspace_id)) or (select private.has_permission('hr.manage',workspace_id))) and workflow_status='draft');
create policy "employment contracts read authorized" on public.employment_contracts for select to authenticated
  using ((select private.owns_employee(employee_id)) or (select private.has_permission('employment.contract.read_all',workspace_id))
    or exists(select 1 from public.employees signer where signer.id=employment_contracts.signatory_employee_id and signer.profile_id=(select auth.uid()))
    or (select private.has_permission('employment.contract.manage',workspace_id)) or (select private.has_permission('hr.read',workspace_id)) or (select private.has_permission('hr.manage',workspace_id)));
revoke insert,update,delete on public.employment_contracts from authenticated;
grant select on public.employment_contracts to authenticated;

create or replace function public.publish_employment_contract(p_contract_id uuid,p_pdf_path text,p_docx_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare row_value public.employment_contracts%rowtype;
begin
  select * into row_value from public.employment_contracts where id=p_contract_id for update;
  if row_value.id is null or row_value.workflow_status<>'approved'
    or not private.has_permission('employment.contract.publish',row_value.workspace_id) then
    raise exception 'Approved agreement and publish permission are required.' using errcode='42501'; end if;
  if p_pdf_path !~ ('^'||row_value.workspace_id::text||'/'||row_value.id::text||'/.*[.]pdf$')
     or p_docx_path !~ ('^'||row_value.workspace_id::text||'/'||row_value.id::text||'/.*[.]docx$') then
    raise exception 'Generated file paths do not match this agreement.' using errcode='22023'; end if;
  if not exists(select 1 from storage.objects where bucket_id='betanor-employment-contracts' and name=p_pdf_path)
     or not exists(select 1 from storage.objects where bucket_id='betanor-employment-contracts' and name=p_docx_path) then
    raise exception 'The final Word and PDF must be uploaded before publication.' using errcode='22023'; end if;
  update public.employment_contracts set workflow_status='published',status='approved',generated_pdf_path=p_pdf_path,generated_docx_path=p_docx_path,published_by=auth.uid(),published_at=now(),updated_by=auth.uid(),updated_at=now()
    where id=row_value.id returning * into row_value;
  return private.employment_contract_json(row_value);
end;
$$;

create or replace function public.record_employment_contract_signature(p_contract_id uuid,p_signature_note text,p_signed_document_path text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare row_value public.employment_contracts%rowtype; signatory_profile uuid;
begin
  select * into row_value from public.employment_contracts where id=p_contract_id for update;
  if row_value.id is null or row_value.workflow_status<>'published' then raise exception 'Only a published agreement can be signed.' using errcode='22023'; end if;
  select profile_id into signatory_profile from public.employees where id=row_value.signatory_employee_id;
  if (signatory_profile is null or signatory_profile<>auth.uid()) and not private.has_permission('employment.contract.sign',row_value.workspace_id) then raise exception 'Only the assigned signatory or an authorized signer can record this signature.' using errcode='42501'; end if;
  if nullif(trim(p_signature_note),'') is null then raise exception 'Signature confirmation is required.' using errcode='22023'; end if;
  if p_signed_document_path is not null and (p_signed_document_path !~ ('^'||row_value.workspace_id::text||'/'||row_value.id::text||'/signed[.]pdf$') or not exists(select 1 from storage.objects where bucket_id='betanor-employment-contracts' and name=p_signed_document_path)) then raise exception 'Signed document path is invalid or missing from private storage.' using errcode='22023'; end if;
  update public.employment_contracts set workflow_status='signed',status='approved',signed_by=auth.uid(),signed_at=now(),signature_method='signatory_acknowledgement',signature_note=trim(p_signature_note),signed_document_path=p_signed_document_path,updated_by=auth.uid(),updated_at=now()
    where id=row_value.id returning * into row_value;
  return private.employment_contract_json(row_value);
end;
$$;

revoke all on function public.publish_employment_contract(uuid,text,text) from public,anon;
revoke all on function public.record_employment_contract_signature(uuid,text,text) from public,anon;
grant execute on function public.publish_employment_contract(uuid,text,text) to authenticated;
grant execute on function public.record_employment_contract_signature(uuid,text,text) to authenticated;

do $$
begin
  if exists(select 1 from pg_catalog.pg_extension where extname='pg_cron') then
    begin
      perform cron.unschedule(jobid) from cron.job where jobname='betanor-employment-contract-reminders';
    exception when undefined_table or undefined_function then null;
    end;
    begin
      perform cron.schedule('betanor-employment-contract-reminders','0 6 * * *','select public.process_employment_contract_reminders()');
    exception when undefined_table or undefined_function then null;
    end;
  end if;
end;
$$;

-- Revoke table-level reads so salary_amount cannot be queried directly through
-- PostgREST. Contract metadata remains readable through RLS; salary values are
-- returned only by the scoped RPC or permission-filtered contract RPCs above.
revoke select on public.employment_contracts from anon,authenticated;
grant select (
  id,employee_id,contract_number,title,starts_on,ends_on,currency_code,status,document_path,
  created_at,updated_at,workspace_id,workflow_status,contract_date,employment_type,
  work_arrangement,work_location,weekly_hours,probation_starts_on,probation_ends_on,
  scope_of_work,responsibilities,benefits,special_terms,notice_period_days,payment_frequency,
  pension_eligible,signatory_employee_id,approved_by,approved_at,published_by,published_at,
  signed_by,signed_at,signed_document_path,generated_pdf_path,generated_docx_path,
  signature_method,signature_note,terminated_at,termination_reason,source_contract_id,
  updated_by,duration_type,compensation_model,payment_terms,confidentiality_terms,
  intellectual_property_terms,termination_conditions,renewal_terms,template_id
) on public.employment_contracts to authenticated;

-- Historical payloads can contain salary amendments; expose lifecycle metadata
-- through the browser, while snapshot/proposed-change JSON stays server-only.
revoke select on public.employment_contract_versions from anon,authenticated;
grant select (id,workspace_id,contract_id,version_number,event_type,content_hash,actor_id,created_at)
  on public.employment_contract_versions to authenticated;
revoke select on public.employment_contract_amendments from anon,authenticated;
grant select (id,workspace_id,contract_id,amendment_number,effective_on,amendment_type,reason,status,
  requested_by,reviewed_by,reviewed_at,signed_by,signed_at,signed_document_path,created_at,updated_at)
  on public.employment_contract_amendments to authenticated;
