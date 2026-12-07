-- Support managers need customer/project labels to create and maintain service records.
-- These policies are read-only and workspace-scoped; write permissions stay in CRM/project modules.
create policy "support staff read customer context"
on public.customers for select to authenticated
using (
  (select private.has_permission('support.manage_contracts', workspace_id))
  or (select private.has_permission('support.manage_assets', workspace_id))
  or (select private.has_permission('support.manage_schedule', workspace_id))
  or (select private.has_permission('support.view_all', workspace_id))
);

create policy "support staff read project context"
on public.projects for select to authenticated
using (
  (select private.has_permission('support.manage_contracts', workspace_id))
  or (select private.has_permission('support.manage_assets', workspace_id))
  or (select private.has_permission('support.manage_schedule', workspace_id))
  or (select private.has_permission('support.view_all', workspace_id))
);
