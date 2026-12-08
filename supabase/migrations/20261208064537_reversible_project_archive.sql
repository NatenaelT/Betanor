alter table public.projects
  add column if not exists archived_at timestamptz;

create index if not exists projects_active_workspace_created_idx
  on public.projects(workspace_id, created_at desc)
  where archived_at is null;

create index if not exists projects_archived_workspace_created_idx
  on public.projects(workspace_id, archived_at desc)
  where archived_at is not null;

drop policy if exists "customer portal reads projects" on public.projects;
create policy "customer portal reads projects" on public.projects for select to authenticated
  using (archived_at is null and customer_id is not null and (select private.customer_portal_has_access(customer_id)));

drop policy if exists "customer portal reads project tasks" on public.tasks;
create policy "customer portal reads project tasks" on public.tasks for select to authenticated
  using (exists (
    select 1 from public.projects project
    where project.id = tasks.project_id
      and project.archived_at is null
      and project.customer_id is not null
      and (select private.customer_portal_has_access(project.customer_id))
  ));
