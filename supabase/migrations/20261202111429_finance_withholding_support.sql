-- Configurable withholding tax evidence on customer receipts and supplier costs.
alter table public.payments
  add column if not exists withholding_base_amount numeric(14,2) not null default 0,
  add column if not exists withholding_rate numeric(7,4) not null default 0,
  add column if not exists withholding_amount numeric(14,2) not null default 0,
  add column if not exists withholding_certificate_number text,
  add column if not exists withholding_certificate_date date;

alter table public.expenses
  add column if not exists withholding_base_amount numeric(14,2) not null default 0,
  add column if not exists withholding_rate numeric(7,4) not null default 0,
  add column if not exists withholding_amount numeric(14,2) not null default 0,
  add column if not exists withholding_certificate_number text,
  add column if not exists withholding_certificate_date date;

alter table public.payments
  add constraint payments_withholding_nonnegative check (withholding_base_amount >= 0 and withholding_rate between 0 and 100 and withholding_amount >= 0);
alter table public.expenses
  add constraint expenses_withholding_nonnegative check (withholding_base_amount >= 0 and withholding_rate between 0 and 100 and withholding_amount >= 0 and withholding_amount <= amount);

create index if not exists payments_withholding_certificate_idx on public.payments(withholding_certificate_number) where withholding_certificate_number is not null;
create index if not exists expenses_withholding_certificate_idx on public.expenses(withholding_certificate_number) where withholding_certificate_number is not null;
