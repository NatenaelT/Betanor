create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entry_number text not null,
  entry_date date not null default current_date,
  memo text not null,
  source_type text not null default 'manual',
  status text not null default 'draft' check (status in ('draft','posted','reversed')),
  created_by uuid references public.profiles(id) on delete set null,
  posted_by uuid references public.profiles(id) on delete set null,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, entry_number)
);

create table public.journal_entry_lines (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references public.journal_entries(id) on delete cascade,
  account_id uuid not null references public.chart_of_accounts(id) on delete restrict,
  description text,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  currency_code text not null default 'ETB',
  created_at timestamptz not null default now(),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);

create index journal_entries_workspace_date_idx on public.journal_entries(workspace_id, entry_date desc);
create index journal_entry_lines_entry_idx on public.journal_entry_lines(journal_entry_id);
create index journal_entry_lines_account_idx on public.journal_entry_lines(account_id);

alter table public.chart_of_accounts enable row level security;
drop policy if exists "finance staff read accounts" on public.chart_of_accounts;
drop policy if exists "finance staff create accounts" on public.chart_of_accounts;
drop policy if exists "finance staff update accounts" on public.chart_of_accounts;
create policy "finance staff read accounts" on public.chart_of_accounts for select to authenticated using ((select private.has_permission('finance.read', workspace_id)));
create policy "finance staff create accounts" on public.chart_of_accounts for insert to authenticated with check ((select private.has_permission('finance.create', workspace_id)));
create policy "finance staff update accounts" on public.chart_of_accounts for update to authenticated using ((select private.has_permission('finance.create', workspace_id))) with check ((select private.has_permission('finance.create', workspace_id)));

alter table public.journal_entries enable row level security;
alter table public.journal_entry_lines enable row level security;
grant select, insert, update, delete on public.chart_of_accounts, public.journal_entries, public.journal_entry_lines to authenticated;
create policy "finance staff read journal entries" on public.journal_entries for select to authenticated using ((select private.has_permission('finance.read', workspace_id)));
create policy "finance staff create journal entries" on public.journal_entries for insert to authenticated with check ((select private.has_permission('finance.create', workspace_id)) and status = 'draft');
create policy "finance staff update journal entries" on public.journal_entries for update to authenticated using ((select private.has_permission('finance.create', workspace_id)) or (select private.has_permission('finance.approve', workspace_id))) with check ((select private.has_permission('finance.create', workspace_id)) or (select private.has_permission('finance.approve', workspace_id)));
create policy "finance staff delete draft journal entries" on public.journal_entries for delete to authenticated using ((select private.has_permission('finance.create', workspace_id)) and status = 'draft');
create policy "finance staff read journal lines" on public.journal_entry_lines for select to authenticated using (exists (select 1 from public.journal_entries e where e.id = journal_entry_id and (select private.has_permission('finance.read', e.workspace_id))));
create policy "finance staff add draft journal lines" on public.journal_entry_lines for insert to authenticated with check (exists (select 1 from public.journal_entries e where e.id = journal_entry_id and e.status = 'draft' and (select private.has_permission('finance.create', e.workspace_id))));
create policy "finance staff edit draft journal lines" on public.journal_entry_lines for update to authenticated using (exists (select 1 from public.journal_entries e where e.id = journal_entry_id and e.status = 'draft' and (select private.has_permission('finance.create', e.workspace_id)))) with check (exists (select 1 from public.journal_entries e where e.id = journal_entry_id and e.status = 'draft' and (select private.has_permission('finance.create', e.workspace_id))));
create policy "finance staff delete draft journal lines" on public.journal_entry_lines for delete to authenticated using (exists (select 1 from public.journal_entries e where e.id = journal_entry_id and e.status = 'draft' and (select private.has_permission('finance.create', e.workspace_id))));

create or replace function private.guard_finance_journal_entry()
returns trigger language plpgsql set search_path = '' as $$
declare debit_total numeric(14,2); credit_total numeric(14,2); line_count integer;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Posted accounting entries cannot be deleted'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status in ('posted','reversed') then
    raise exception 'Posted accounting entries are immutable';
  end if;
  if new.status = 'posted' then
    select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) into debit_total, credit_total, line_count from public.journal_entry_lines where journal_entry_id = new.id;
    if line_count < 2 or debit_total <= 0 or debit_total <> credit_total then raise exception 'Journal entry must contain at least two lines and balanced debit and credit totals'; end if;
    new.posted_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_finance_journal_entry() from public, anon, authenticated;
create trigger guard_finance_journal_entry before update or delete on public.journal_entries for each row execute function private.guard_finance_journal_entry();

create or replace function private.prevent_posted_journal_line_mutation()
returns trigger language plpgsql set search_path = '' as $$
declare entry_status text;
begin
  select status into entry_status from public.journal_entries where id = case when tg_op = 'DELETE' then old.journal_entry_id else new.journal_entry_id end;
  if entry_status is distinct from 'draft' then raise exception 'Lines on posted accounting entries cannot be changed'; end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function private.prevent_posted_journal_line_mutation() from public, anon, authenticated;
create trigger prevent_posted_journal_line_mutation before insert or update or delete on public.journal_entry_lines for each row execute function private.prevent_posted_journal_line_mutation();

insert into public.permissions(code,module,description) values ('finance.ledger.read','finance','Read journal entries and ledger') on conflict (code) do nothing;
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p on p.code='finance.ledger.read'
where r.workspace_id is null and r.code in ('SUPER_ADMIN','ADMIN','MANAGEMENT','FINANCE_MANAGER','FINANCE_STAFF') on conflict do nothing;
