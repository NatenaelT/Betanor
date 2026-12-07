-- Publishing payroll is an authenticated finance/HR action. The function
-- performs a permission check internally; remove the default PUBLIC grant too.
revoke execute on function public.publish_payroll_cycle(uuid, text) from public, anon;
grant execute on function public.publish_payroll_cycle(uuid, text) to authenticated;
