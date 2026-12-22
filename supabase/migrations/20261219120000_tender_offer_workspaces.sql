-- Tender preparation offers with role-scoped financial visibility and immutable versions.
insert into public.permissions(code, module, description)
values
  ('tender.offer_review', 'tenders', 'Review and approve tender offers'),
  ('tender.view_financial_offer', 'tenders', 'View confidential tender financial offers')
on conflict (code) do update set module = excluded.module, description = excluded.description;

with seed(role_code, permission_code) as (
  values
    ('SUPER_ADMIN', 'tender.offer_review'), ('SUPER_ADMIN', 'tender.view_financial_offer'),
    ('ADMIN', 'tender.offer_review'), ('ADMIN', 'tender.view_financial_offer'),
    ('MANAGEMENT', 'tender.offer_review'), ('MANAGEMENT', 'tender.view_financial_offer'),
    ('SALES_MANAGER', 'tender.offer_review'), ('SALES_MANAGER', 'tender.view_financial_offer'),
    ('FINANCE_MANAGER', 'tender.offer_review'), ('FINANCE_MANAGER', 'tender.view_financial_offer'),
    ('FINANCE_STAFF', 'tender.view_financial_offer')
)
insert into public.role_permissions(role_id, permission_id)
select role.id, permission.id
from seed
join public.roles role on role.code = seed.role_code and role.workspace_id is null
join public.permissions permission on permission.code = seed.permission_code
on conflict do nothing;

create table if not exists public.tender_offers (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  offer_type text not null check (offer_type in ('TECHNICAL', 'FINANCIAL')),
  title text not null,
  version integer not null default 1 check (version > 0),
  content jsonb not null default '{}'::jsonb,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED')),
  review_note text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  updated_by uuid not null references public.profiles(id) on delete restrict,
  submitted_for_review_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(tender_id, offer_type)
);

create table if not exists public.tender_offer_versions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.tender_offers(id) on delete cascade,
  version integer not null check (version > 0),
  title text not null,
  content jsonb not null,
  status text not null,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(offer_id, version)
);

alter table public.tender_requirements
  add column if not exists assignee_id uuid references public.profiles(id) on delete set null,
  add column if not exists due_at timestamptz,
  add column if not exists review_status text not null default 'NOT_REQUIRED'
    check (review_status in ('NOT_REQUIRED','PENDING','APPROVED','CHANGES_REQUESTED')),
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz;
create index if not exists tender_requirements_assignee_due_idx
  on public.tender_requirements(assignee_id, due_at) where assignee_id is not null;

create index if not exists tender_offers_tender_idx on public.tender_offers(tender_id, offer_type);
create index if not exists tender_offer_versions_history_idx on public.tender_offer_versions(offer_id, version desc);
alter table public.tender_submissions
  add column if not exists email_message_id uuid references public.email_messages(id) on delete set null;
alter table public.tender_offers enable row level security;
alter table public.tender_offer_versions enable row level security;
grant select, insert, update on public.tender_offers to authenticated;
grant select on public.tender_offer_versions to authenticated;

drop policy if exists tender_offers_read on public.tender_offers;
create policy tender_offers_read on public.tender_offers for select to authenticated
using (exists (
  select 1 from public.tenders tender
  where tender.id = tender_offers.tender_id
    and (select private.has_permission('tender.read', tender.workspace_id))
    and (tender_offers.offer_type <> 'FINANCIAL' or (select private.has_permission('tender.view_financial_offer', tender.workspace_id)))
));

drop policy if exists tender_offers_create on public.tender_offers;
create policy tender_offers_create on public.tender_offers for insert to authenticated
with check (created_by = (select auth.uid()) and updated_by = (select auth.uid()) and status = 'DRAFT'
  and exists (select 1 from public.tenders tender where tender.id = tender_offers.tender_id
    and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED')
    and tender.archived_at is null and (select private.has_permission('tender.edit', tender.workspace_id))
    and (offer_type <> 'FINANCIAL' or (select private.has_permission('tender.view_financial_offer', tender.workspace_id)))));

drop policy if exists tender_offers_update on public.tender_offers;
create policy tender_offers_update on public.tender_offers for update to authenticated
using (exists (select 1 from public.tenders tender where tender.id = tender_offers.tender_id
  and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED') and tender.archived_at is null
  and ((select private.has_permission('tender.edit', tender.workspace_id)) or (select private.has_permission('tender.offer_review', tender.workspace_id)))
  and (offer_type <> 'FINANCIAL' or (select private.has_permission('tender.view_financial_offer', tender.workspace_id)))))
with check (exists (select 1 from public.tenders tender where tender.id = tender_offers.tender_id
  and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED') and tender.archived_at is null
  and ((select private.has_permission('tender.edit', tender.workspace_id)) or (select private.has_permission('tender.offer_review', tender.workspace_id)))
  and (offer_type <> 'FINANCIAL' or (select private.has_permission('tender.view_financial_offer', tender.workspace_id)))));

drop policy if exists tender_offer_versions_read on public.tender_offer_versions;
create policy tender_offer_versions_read on public.tender_offer_versions for select to authenticated
using (exists (select 1 from public.tender_offers offer where offer.id = tender_offer_versions.offer_id));

create or replace function private.guard_tender_offer_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare tender_status text; tender_archived timestamptz; content_changed boolean;
begin
  if new.updated_by is distinct from (select auth.uid()) then
    raise exception 'Tender offer changes must be attributed to the current user';
  end if;
  select status, archived_at into tender_status, tender_archived from public.tenders where id = old.tender_id;
  if tender_status in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED') or tender_archived is not null then
    raise exception 'Tender offers cannot be changed after tender submission, close, or archive';
  end if;
  if old.tender_id is distinct from new.tender_id or old.offer_type is distinct from new.offer_type then
    raise exception 'Tender offer identity is immutable';
  end if;
  content_changed := old.content is distinct from new.content or old.title is distinct from new.title;
  if old.status is not distinct from new.status
    and (old.review_note is distinct from new.review_note or old.reviewed_by is distinct from new.reviewed_by or old.reviewed_at is distinct from new.reviewed_at) then
    raise exception 'Tender offer review fields may only change through a review decision';
  end if;
  if content_changed then
    if old.status = 'IN_REVIEW' or new.status is distinct from old.status then
      raise exception 'Save offer content before submitting it for review';
    end if;
    if old.status in ('APPROVED','CHANGES_REQUESTED') then
      new.status := 'DRAFT';
      new.review_note := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.submitted_for_review_at := null;
    end if;
  end if;
  if old.status is distinct from new.status and not content_changed then
    if not ((old.status = 'DRAFT' and new.status = 'IN_REVIEW')
      or (old.status = 'CHANGES_REQUESTED' and new.status = 'IN_REVIEW')
      or (old.status = 'IN_REVIEW' and new.status in ('APPROVED','CHANGES_REQUESTED'))) then
      raise exception 'Invalid tender offer review transition';
    end if;
    if old.status = 'IN_REVIEW' then
      if not (select private.has_permission('tender.offer_review', (select workspace_id from public.tenders where id = old.tender_id))) then
        raise exception 'Tender offer review permission is required to decide an offer';
      end if;
    elsif not (select private.has_permission('tender.edit', (select workspace_id from public.tenders where id = old.tender_id))) then
      raise exception 'Tender edit permission is required to submit an offer for review';
    end if;
    if new.status = 'IN_REVIEW' then
      new.submitted_for_review_at := now();
      new.review_note := null;
    elsif new.status = 'CHANGES_REQUESTED' and nullif(trim(new.review_note), '') is null then
      raise exception 'A review note is required when requesting changes';
    end if;
    new.reviewed_by := case when new.status in ('APPROVED','CHANGES_REQUESTED') then (select auth.uid()) else null end;
    new.reviewed_at := case when new.status in ('APPROVED','CHANGES_REQUESTED') then now() else null end;
  end if;
  if old.content is distinct from new.content or old.title is distinct from new.title then
    insert into public.tender_offer_versions(offer_id, version, title, content, status, created_by)
    values (old.id, old.version, old.title, old.content, old.status, old.updated_by)
    on conflict (offer_id, version) do nothing;
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_tender_offer_update() from public, anon, authenticated;
drop trigger if exists guard_tender_offer_update on public.tender_offers;
create trigger guard_tender_offer_update before update on public.tender_offers
for each row execute function private.guard_tender_offer_update();

create or replace function private.snapshot_new_tender_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tender_offer_versions(offer_id, version, title, content, status, created_by)
  values (new.id, new.version, new.title, new.content, new.status, new.created_by)
  on conflict (offer_id, version) do nothing;
  return new;
end;
$$;
revoke all on function private.snapshot_new_tender_offer() from public, anon, authenticated;
drop trigger if exists snapshot_new_tender_offer on public.tender_offers;
create trigger snapshot_new_tender_offer after insert on public.tender_offers
for each row execute function private.snapshot_new_tender_offer();

create or replace function private.prevent_tender_offer_version_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Tender offer version history is immutable';
end;
$$;
revoke all on function private.prevent_tender_offer_version_change() from public, anon, authenticated;
drop trigger if exists tender_offer_versions_immutable on public.tender_offer_versions;
create trigger tender_offer_versions_immutable before update or delete on public.tender_offer_versions
for each row execute function private.prevent_tender_offer_version_change();

drop policy if exists tender_activities_create on public.tender_activities;
create policy tender_activities_create on public.tender_activities for insert to authenticated
with check (actor_id = (select auth.uid()) and exists (
  select 1 from public.tenders tender where tender.id = tender_activities.tender_id
    and ((select private.has_permission('tender.edit', tender.workspace_id))
      or (select private.has_permission('tender.offer_review', tender.workspace_id)))
));
