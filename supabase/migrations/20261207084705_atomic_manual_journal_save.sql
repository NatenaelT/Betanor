create or replace function public.finance_save_manual_journal(
  p_workspace_id uuid,
  p_entry_id uuid,
  p_entry_number text,
  p_entry_date date,
  p_memo text,
  p_lines jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved_entry_id uuid;
  active_account_count integer;
  journal_line jsonb;
  line_account_id uuid;
  line_description text;
  line_debit numeric;
  line_credit numeric;
  debit_total numeric := 0;
  credit_total numeric := 0;
  active_account_ids uuid[] := '{}'::uuid[];
begin
  if not coalesce((select private.has_permission('finance.create', p_workspace_id)), false) then
    raise exception using errcode = '42501', message = 'Finance create permission is required';
  end if;

  if p_entry_date is null
    or p_memo is null
    or length(btrim(p_memo)) = 0
    or length(p_memo) > 240
  then
    raise exception using errcode = '22023', message = 'A dated, balanced manual journal entry is required';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception using errcode = '22023', message = 'Journal lines must be supplied as a list';
  end if;
  if jsonb_array_length(p_lines) < 2 or jsonb_array_length(p_lines) > 100 then
    raise exception using errcode = '22023', message = 'A journal must contain between two and one hundred lines';
  end if;

  for journal_line in select value from jsonb_array_elements(p_lines) as lines(value)
  loop
    if jsonb_typeof(journal_line) <> 'object' then
      raise exception using errcode = '22023', message = 'Each journal line must be an object';
    end if;

    line_account_id := nullif(journal_line ->> 'account_id', '')::uuid;
    line_description := nullif(btrim(journal_line ->> 'description'), '');
    line_debit := coalesce(nullif(journal_line ->> 'debit', '')::numeric, 0);
    line_credit := coalesce(nullif(journal_line ->> 'credit', '')::numeric, 0);

    if line_account_id is null
      or length(coalesce(line_description, '')) > 240
      or line_debit < 0
      or line_credit < 0
      or line_debit > 999999999999.99
      or line_credit > 999999999999.99
      or line_debit <> round(line_debit, 2)
      or line_credit <> round(line_credit, 2)
      or ((line_debit > 0) = (line_credit > 0))
    then
      raise exception using errcode = '22023', message = 'Each journal line needs one positive ETB debit or credit';
    end if;

    debit_total := debit_total + line_debit;
    credit_total := credit_total + line_credit;
    if debit_total > 999999999999.99 or credit_total > 999999999999.99 then
      raise exception using errcode = '22023', message = 'Journal totals exceed the supported ETB range';
    end if;
    if not (line_account_id = any(active_account_ids)) then
      active_account_ids := array_append(active_account_ids, line_account_id);
    end if;
  end loop;

  if debit_total <= 0 or debit_total <> credit_total then
    raise exception using errcode = '22023', message = 'Journal debits and credits must balance';
  end if;

  select count(*)
    into active_account_count
    from public.chart_of_accounts
   where workspace_id = p_workspace_id
     and id = any(active_account_ids)
     and is_active;

  if active_account_count <> cardinality(active_account_ids) then
    raise exception using errcode = '22023', message = 'Every journal account must be active in this workspace';
  end if;

  if p_entry_id is null then
    if p_entry_number is null or p_entry_number !~ '^JE-[0-9]{4}-[A-Z0-9]{8}$' then
      raise exception using errcode = '22023', message = 'A valid journal reference is required';
    end if;

    insert into public.journal_entries (
      workspace_id,
      entry_number,
      entry_date,
      memo,
      created_by,
      status
    ) values (
      p_workspace_id,
      p_entry_number,
      p_entry_date,
      btrim(p_memo),
      (select auth.uid()),
      'draft'
    ) returning id into saved_entry_id;
  else
    update public.journal_entries
       set entry_date = p_entry_date,
           memo = btrim(p_memo)
     where id = p_entry_id
       and workspace_id = p_workspace_id
       and status = 'draft'
    returning id into saved_entry_id;

    if saved_entry_id is null then
      raise exception using errcode = '42501', message = 'Only an accessible draft journal entry can be edited';
    end if;

    delete from public.journal_entry_lines
     where journal_entry_id = saved_entry_id;
  end if;

  insert into public.journal_entry_lines (
    journal_entry_id,
    account_id,
    description,
    debit,
    credit,
    currency_code
  )
  select
    saved_entry_id,
    (line.value ->> 'account_id')::uuid,
    coalesce(nullif(btrim(line.value ->> 'description'), ''), btrim(p_memo)),
    coalesce(nullif(line.value ->> 'debit', '')::numeric, 0),
    coalesce(nullif(line.value ->> 'credit', '')::numeric, 0),
    'ETB'
  from jsonb_array_elements(p_lines) as line(value);

  return saved_entry_id;
end;
$$;

revoke all on function public.finance_save_manual_journal(uuid, uuid, text, date, text, jsonb) from public, anon;
grant execute on function public.finance_save_manual_journal(uuid, uuid, text, date, text, jsonb) to authenticated;
