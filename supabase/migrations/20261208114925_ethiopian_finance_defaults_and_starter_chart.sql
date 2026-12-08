-- Ethiopia-oriented operating defaults. The account set below is a starter
-- template, not an officially prescribed chart or a source of opening balances.
alter table public.workspace_finance_settings
  alter column fiscal_year_start_day set default 8;

drop policy if exists "settings managers write finance settings" on public.workspace_finance_settings;
create policy "finance managers write finance settings" on public.workspace_finance_settings
  for all to authenticated
  using (
    (select private.has_permission('settings.manage', workspace_id))
    or (
      (select private.has_permission('finance.create', workspace_id))
      and (select private.has_permission('finance.approve', workspace_id))
    )
  )
  with check (
    (select private.has_permission('settings.manage', workspace_id))
    or (
      (select private.has_permission('finance.create', workspace_id))
      and (select private.has_permission('finance.approve', workspace_id))
    )
  );

insert into public.workspace_finance_settings (
  workspace_id,
  fiscal_year_start_month,
  fiscal_year_start_day
)
select id, 7, 8
from public.workspaces
where slug = 'betanor'
on conflict (workspace_id) do nothing;

insert into public.chart_of_accounts (
  workspace_id,
  account_code,
  name,
  account_type,
  is_active
)
select
  workspace.id,
  account.account_code,
  account.name,
  account.account_type,
  true
from public.workspaces workspace
cross join (values
  ('1010', 'Cash on hand', 'asset'),
  ('1020', 'Cash at banks', 'asset'),
  ('1030', 'Accounts receivable', 'asset'),
  ('1040', 'Employee advances and receivables', 'asset'),
  ('1050', 'Prepaid expenses', 'asset'),
  ('1060', 'VAT recoverable (input VAT)', 'asset'),
  ('1070', 'Withholding tax receivable', 'asset'),
  ('1080', 'Inventory', 'asset'),
  ('1500', 'Property and equipment', 'asset'),
  ('1590', 'Accumulated depreciation', 'asset'),
  ('2010', 'Accounts payable', 'liability'),
  ('2020', 'VAT payable (output VAT)', 'liability'),
  ('2030', 'Withholding tax payable', 'liability'),
  ('2040', 'Payroll and benefits payable', 'liability'),
  ('2050', 'Customer advances', 'liability'),
  ('2060', 'Accrued expenses', 'liability'),
  ('2070', 'Business income tax payable', 'liability'),
  ('2510', 'Long-term borrowings', 'liability'),
  ('3010', 'Share capital', 'equity'),
  ('3020', 'Retained earnings', 'equity'),
  ('4010', 'Service revenue', 'income'),
  ('4020', 'Product revenue', 'income'),
  ('4030', 'Other operating income', 'income'),
  ('5010', 'Direct project costs', 'expense'),
  ('5020', 'Cost of goods sold', 'expense'),
  ('6010', 'Salaries and employee benefits', 'expense'),
  ('6020', 'Rent and utilities', 'expense'),
  ('6030', 'Transport and travel', 'expense'),
  ('6040', 'Professional services', 'expense'),
  ('6050', 'Office and communication', 'expense'),
  ('6060', 'Repairs and maintenance', 'expense'),
  ('6070', 'Depreciation expense', 'expense'),
  ('6080', 'Bank charges', 'expense'),
  ('6090', 'Foreign exchange loss', 'expense'),
  ('6100', 'Other operating expenses', 'expense'),
  ('6110', 'Finance costs', 'expense')
) as account(account_code, name, account_type)
where workspace.slug = 'betanor'
on conflict (workspace_id, account_code) do nothing;
