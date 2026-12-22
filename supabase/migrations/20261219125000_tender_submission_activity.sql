-- Keep the audit timeline in the same transaction as final submission.
create or replace function private.log_final_tender_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tender_activities(tender_id, activity_type, body, actor_id, metadata)
  values (
    new.tender_id,
    'TENDER_SUBMITTED',
    'Final package recorded using ' || coalesce(new.submission_method, 'unspecified method') || '.',
    new.submitted_by,
    jsonb_build_object('submission_id', new.id, 'content_hash', new.content_hash, 'email_message_id', new.email_message_id)
  );
  return new;
end;
$$;
revoke all on function private.log_final_tender_submission() from public, anon, authenticated;
drop trigger if exists log_final_tender_submission on public.tender_submissions;
create trigger log_final_tender_submission
after insert on public.tender_submissions
for each row execute function private.log_final_tender_submission();
