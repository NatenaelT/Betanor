-- Reusable, independently managed clauses for employment agreements.
-- Contract drafts copy the clause text, so later template changes never alter
-- an existing or signed agreement.
create table if not exists public.employment_clause_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  field_key text not null check (field_key in (
    'scope_of_work', 'responsibilities', 'benefits', 'payment_terms',
    'confidentiality_terms', 'intellectual_property_terms',
    'termination_conditions', 'renewal_terms', 'special_terms'
  )),
  name text not null check (char_length(trim(name)) between 1 and 120),
  content text not null check (char_length(trim(content)) between 1 and 10000),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists employment_clause_templates_name_unique
  on public.employment_clause_templates(workspace_id, field_key, lower(name));
create index if not exists employment_clause_templates_field_active_idx
  on public.employment_clause_templates(workspace_id, field_key, is_active, updated_at desc);

alter table public.employment_clause_templates enable row level security;
revoke all on public.employment_clause_templates from anon, authenticated;
grant select, insert, update, delete on public.employment_clause_templates to authenticated;

create policy "employment clause templates read" on public.employment_clause_templates
  for select to authenticated
  using (
    (select private.has_permission('employment.template.manage', workspace_id))
    or (select private.has_permission('employment.contract.manage', workspace_id))
    or (select private.has_permission('employment.contract.read_all', workspace_id))
    or (select private.has_permission('hr.manage', workspace_id))
    or (select private.has_permission('hr.read', workspace_id))
  );

create policy "employment clause templates manage" on public.employment_clause_templates
  for all to authenticated
  using ((select private.has_permission('employment.template.manage', workspace_id)))
  with check ((select private.has_permission('employment.template.manage', workspace_id)));
