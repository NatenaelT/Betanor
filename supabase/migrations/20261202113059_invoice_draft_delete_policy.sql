grant delete on table public.invoices to authenticated;

create policy "finance staff delete draft invoices"
  on public.invoices
  for delete
  to authenticated
  using (
    (select private.has_permission('finance.create', workspace_id))
    and status = 'draft'
  );
