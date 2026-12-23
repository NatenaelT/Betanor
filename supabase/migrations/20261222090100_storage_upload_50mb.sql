-- Storage evaluates every applicable storage.objects policy. The employment
-- upload policies contain EXISTS checks against signing requests; without a
-- table SELECT grant PostgreSQL aborts otherwise unrelated uploads while
-- evaluating those policies. RLS remains enabled with no end-user SELECT
-- policy, so granting the SQL privilege does not expose signing-request rows.
revoke select on table public.employment_contract_signing_requests from anon, public;
grant select on table public.employment_contract_signing_requests to authenticated;

-- Tender supporting documents and email attachments may each be up to 50 MiB.
update storage.buckets
set file_size_limit = 52428800
where id = 'betanor-tender-checklists';

update storage.buckets
set file_size_limit = 52428800
where id = 'betanor-email-attachments';
