drop policy if exists "project staff delete" on public.projects;
revoke delete on public.projects from authenticated, anon;
