-- The GO/NO-GO status transition is unchanged. New GO decisions must leave the
-- checklist empty so staff can create only requirements they have reviewed.
-- Existing checklist rows and attachments are preserved.
create or replace function private.add_tender_requirements_on_go(p_tender public.tenders)
returns void language plpgsql security definer set search_path = '' as $$
begin
  return;
end;
$$;
revoke all on function private.add_tender_requirements_on_go(public.tenders) from public, anon, authenticated;
