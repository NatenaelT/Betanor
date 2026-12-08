-- Keep applications, evaluations, and candidate files attached to vacancies.
-- HR removes vacancies from public use through the reversible archived status.
drop policy if exists "hr delete job openings" on public.job_openings;
revoke delete on public.job_openings from authenticated, anon;
