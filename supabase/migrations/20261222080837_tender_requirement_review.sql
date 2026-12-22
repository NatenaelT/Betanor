alter table public.tender_requirements
  add column if not exists review_note text;

drop policy if exists tender_requirements_write on public.tender_requirements;
drop policy if exists tender_requirements_read on public.tender_requirements;
drop policy if exists tender_requirements_insert on public.tender_requirements;
drop policy if exists tender_requirements_update on public.tender_requirements;
drop policy if exists tender_requirements_delete on public.tender_requirements;
create policy tender_requirements_read on public.tender_requirements for select to authenticated
using (exists (
  select 1 from public.tenders tender where tender.id = tender_requirements.tender_id
    and (select private.has_permission('tender.read', tender.workspace_id))
    and (tender_requirements.category is distinct from 'Financial'
      or (select private.has_permission('tender.view_financial_offer', tender.workspace_id)))
));
create policy tender_requirements_insert on public.tender_requirements for insert to authenticated
with check (exists (
  select 1 from public.tenders tender where tender.id = tender_requirements.tender_id
    and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED')
    and tender.archived_at is null
    and (select private.has_permission('tender.edit', tender.workspace_id))
));
create policy tender_requirements_update on public.tender_requirements for update to authenticated
using (exists (
  select 1 from public.tenders tender where tender.id = tender_requirements.tender_id
    and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED')
    and tender.archived_at is null
    and ((select private.has_permission('tender.edit', tender.workspace_id))
      or (select private.has_permission('tender.offer_review', tender.workspace_id)))
))
with check (exists (
  select 1 from public.tenders tender where tender.id = tender_requirements.tender_id
    and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED')
    and tender.archived_at is null
    and ((select private.has_permission('tender.edit', tender.workspace_id))
      or (select private.has_permission('tender.offer_review', tender.workspace_id)))
));
create policy tender_requirements_delete on public.tender_requirements for delete to authenticated
using (exists (
  select 1 from public.tenders tender where tender.id = tender_requirements.tender_id
    and tender.status not in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED')
    and tender.archived_at is null
    and (select private.has_permission('tender.edit', tender.workspace_id))
));

create or replace function private.guard_tender_requirement_review_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  tender_workspace_id uuid;
  tender_status text;
  tender_archived_at timestamptz;
  content_changed boolean;
  progress_changed boolean;
  actor_id uuid := (select auth.uid());
begin
  select workspace_id, status, archived_at into tender_workspace_id, tender_status, tender_archived_at
    from public.tenders where id = new.tender_id;
  if not found then raise exception 'Tender not found.' using errcode = 'P0002'; end if;

  if tender_status in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED') or tender_archived_at is not null then
    raise exception 'Tender checklist cannot be changed after submission, close, or archive.' using errcode = '55000';
  end if;

  if tg_op = 'INSERT' then
    if not (select private.has_permission('tender.edit', tender_workspace_id)) then
      raise exception 'Tender edit permission is required.' using errcode = '42501';
    end if;
    new.review_status := 'NOT_REQUIRED';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
    return new;
  end if;

  if old.id is distinct from new.id or old.tender_id is distinct from new.tender_id then
    raise exception 'Checklist item identity and tender relationship are immutable.' using errcode = '42501';
  end if;

  content_changed := (new.title, new.description, new.category, new.is_mandatory,
    new.assignee_id, new.due_at, new.attachment_path, new.attachment_file_name,
    new.attachment_mime_type, new.attachment_size_bytes)
    is distinct from
    (old.title, old.description, old.category, old.is_mandatory,
    old.assignee_id, old.due_at, old.attachment_path, old.attachment_file_name,
    old.attachment_mime_type, old.attachment_size_bytes);
  progress_changed := (new.is_complete, new.completed_by, new.completed_at)
    is distinct from (old.is_complete, old.completed_by, old.completed_at);
  if progress_changed then
    if not (select private.has_permission('tender.edit', tender_workspace_id)) then
      raise exception 'Tender edit permission is required to change checklist completion.' using errcode = '42501';
    end if;
    new.completed_by := case when new.is_complete then actor_id else null end;
    new.completed_at := case when new.is_complete then now() else null end;
  end if;
  if content_changed then
    if not (select private.has_permission('tender.edit', tender_workspace_id)) then
      raise exception 'Tender edit permission is required to change a checklist item.' using errcode = '42501';
    end if;
    new.review_status := 'NOT_REQUIRED';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
  elsif new.review_status is distinct from old.review_status then
    if new.review_status = 'PENDING' then
      if not (select private.has_permission('tender.edit', tender_workspace_id))
        or old.review_status not in ('NOT_REQUIRED', 'CHANGES_REQUESTED') then
        raise exception 'This checklist item cannot be submitted for review.' using errcode = '42501';
      end if;
      if new.attachment_path is null then
        raise exception 'Attach the checklist document before submitting it for review.' using errcode = '22023';
      end if;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.review_note := null;
    elsif new.review_status in ('APPROVED', 'CHANGES_REQUESTED') then
      if not (select private.has_permission('tender.offer_review', tender_workspace_id))
        or old.review_status <> 'PENDING' or new.reviewed_by is distinct from actor_id then
        raise exception 'Tender review permission is required.' using errcode = '42501';
      end if;
      if new.review_status = 'CHANGES_REQUESTED' and nullif(trim(coalesce(new.review_note, '')), '') is null then
        raise exception 'A review note is required when requesting changes.' using errcode = '22023';
      end if;
      new.reviewed_at := now();
    else
      raise exception 'Invalid checklist review transition.' using errcode = '22023';
    end if;
  elsif (new.reviewed_by, new.reviewed_at, new.review_note)
      is distinct from (old.reviewed_by, old.reviewed_at, old.review_note) then
    raise exception 'Checklist review fields can only change through a review transition.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_tender_requirement_review_fields() from public, anon, authenticated;
drop trigger if exists guard_tender_requirement_review_fields on public.tender_requirements;
create trigger guard_tender_requirement_review_fields
before insert or update on public.tender_requirements
for each row execute function private.guard_tender_requirement_review_fields();

create or replace function private.guard_tender_requirement_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare tender_workspace_id uuid; tender_status text; tender_archived_at timestamptz;
begin
  select workspace_id, status, archived_at into tender_workspace_id, tender_status, tender_archived_at
    from public.tenders where id = old.tender_id;
  if not found then raise exception 'Tender not found.' using errcode = 'P0002'; end if;
  if tender_status in ('SUBMITTED','UNDER_EVALUATION','AWARDED','LOST','CANCELLED') or tender_archived_at is not null then
    raise exception 'Tender checklist cannot be deleted after submission, close, or archive.' using errcode = '55000';
  end if;
  if not (select private.has_permission('tender.edit', tender_workspace_id)) then
    raise exception 'Tender edit permission is required.' using errcode = '42501';
  end if;
  return old;
end;
$$;

revoke all on function private.guard_tender_requirement_delete() from public, anon, authenticated;
drop trigger if exists guard_tender_requirement_delete on public.tender_requirements;
create trigger guard_tender_requirement_delete
before delete on public.tender_requirements
for each row execute function private.guard_tender_requirement_delete();

create or replace function private.guard_tender_submission_documents()
returns trigger language plpgsql security definer set search_path = '' as $$
declare selected_document_id uuid; selected_count integer; distinct_count integer;
begin
  if new.snapshot is null or coalesce(jsonb_typeof(new.snapshot->'selected_document_ids'), '') <> 'array' then
    raise exception 'The immutable submission snapshot has no valid selected document list.' using errcode = '22023';
  end if;
  if jsonb_array_length(new.snapshot->'selected_document_ids') > 200 then
    raise exception 'A submission may include at most 200 checklist files.' using errcode = '22023';
  end if;
  select count(*), count(distinct selected.value)
    into selected_count, distinct_count
    from jsonb_array_elements_text(new.snapshot->'selected_document_ids') as selected(value);
  if selected_count <> distinct_count then
    raise exception 'The selected document list contains duplicates.' using errcode = '22023';
  end if;
  for selected_document_id in
    select value::uuid from jsonb_array_elements_text(new.snapshot->'selected_document_ids') as selected(value)
  loop
    if not exists (
      select 1 from public.tender_requirements requirement
      where requirement.id = selected_document_id
        and requirement.tender_id = new.tender_id
        and requirement.attachment_path is not null
        and requirement.review_status = 'APPROVED'
    ) then
      raise exception 'Every selected submission file must be attached to this tender and approved.' using errcode = '55000';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function private.guard_tender_submission_documents() from public, anon, authenticated;
drop trigger if exists guard_tender_submission_documents on public.tender_submissions;
create trigger guard_tender_submission_documents
before insert on public.tender_submissions
for each row execute function private.guard_tender_submission_documents();
