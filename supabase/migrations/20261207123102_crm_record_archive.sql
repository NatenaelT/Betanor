-- Add reversible soft-archive markers to CRM records while preserving their audit history.
alter table public.customers add column if not exists archived_at timestamptz;
alter table public.customer_contacts add column if not exists archived_at timestamptz;
alter table public.leads add column if not exists archived_at timestamptz;
alter table public.opportunities add column if not exists archived_at timestamptz;

create index if not exists customers_workspace_active_created_idx
  on public.customers(workspace_id, created_at desc) where archived_at is null;
create index if not exists customer_contacts_active_customer_created_idx
  on public.customer_contacts(customer_id, created_at desc) where archived_at is null;
create index if not exists leads_workspace_active_created_idx
  on public.leads(workspace_id, created_at desc) where archived_at is null;
create index if not exists opportunities_workspace_active_created_idx
  on public.opportunities(workspace_id, created_at desc) where archived_at is null;

comment on column public.customers.archived_at is 'CRM soft-archive timestamp; retained records remain available for audit and historical links.';
comment on column public.customer_contacts.archived_at is 'CRM soft-archive timestamp; retained records remain available for audit and historical links.';
comment on column public.leads.archived_at is 'CRM soft-archive timestamp; retained records remain available for audit and historical links.';
comment on column public.opportunities.archived_at is 'CRM soft-archive timestamp; retained records remain available for audit and historical links.';
