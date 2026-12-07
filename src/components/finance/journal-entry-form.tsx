"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/input";
import { formatEtb } from "@/lib/finance";

export type JournalEntryLineInput = {
  accountId: string;
  description: string;
  debit: string;
  credit: string;
};

type JournalAccountOption = { id: string; code: string; name: string };
type JournalEntryAction = (formData: FormData) => void | Promise<void>;
type JournalEntryRow = JournalEntryLineInput & { rowId: string };

const MAX_CENTS = 99_999_999_999_999;

function amountToCents(value: string): number | null {
  if (value === "") return 0;
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}

function blankLine(rowId: string): JournalEntryRow {
  return { rowId, accountId: "", description: "", debit: "", credit: "" };
}

export function JournalEntryForm({
  action,
  accounts,
  initialLines,
  entryDate,
  memo,
  submitLabel,
  cancelHref,
}: {
  action: JournalEntryAction;
  accounts: JournalAccountOption[];
  initialLines: JournalEntryLineInput[];
  entryDate: string;
  memo: string;
  submitLabel: string;
  cancelHref?: string;
}) {
  const [rows, setRows] = useState<JournalEntryRow[]>(() => initialLines.length
    ? initialLines.map((line, index) => ({ ...line, rowId: `existing-${index}` }))
    : [blankLine("new-1"), blankLine("new-2")]);

  const updateLine = (rowId: string, update: Partial<JournalEntryLineInput>) => {
    setRows((current) => current.map((row) => row.rowId === rowId ? { ...row, ...update } : row));
  };

  const parsed = rows.map((row) => ({
    debit: amountToCents(row.debit),
    credit: amountToCents(row.credit),
    valid: Boolean(row.accountId)
      && row.description.length <= 240
      && amountToCents(row.debit) !== null
      && amountToCents(row.credit) !== null
      && ((amountToCents(row.debit) ?? 0) > 0) !== ((amountToCents(row.credit) ?? 0) > 0),
  }));
  const debitTotal = parsed.reduce((total, line) => total + (line.debit ?? 0), 0);
  const creditTotal = parsed.reduce((total, line) => total + (line.credit ?? 0), 0);
  const balanced = rows.length >= 2
    && rows.length <= 100
    && parsed.every((line) => line.valid)
    && debitTotal > 0
    && debitTotal === creditTotal
    && debitTotal <= MAX_CENTS;
  const serializedLines = JSON.stringify(rows.map(({ accountId, description, debit, credit }) => ({ accountId, description, debit, credit })));

  return <form action={action} className="mt-5 space-y-5">
    <div className="grid gap-4 md:grid-cols-3">
      <div className="md:col-span-2">
        <FieldLabel htmlFor="journal-memo">Transaction title</FieldLabel>
        <Input id="journal-memo" name="memo" maxLength={240} required defaultValue={memo} placeholder="For example: monthly office rent" />
      </div>
      <div>
        <FieldLabel htmlFor="journal-date">Accounting date</FieldLabel>
        <Input id="journal-date" name="entryDate" required type="date" defaultValue={entryDate} />
      </div>
    </div>

    <div className="space-y-3">
      {rows.map((row, index) => <fieldset key={row.rowId} className="rounded-xl border border-[var(--betanor-border)] p-3 sm:p-4">
        <legend className="px-1 text-xs font-semibold text-[var(--betanor-muted)]">Journal line {index + 1}</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-4">
            <FieldLabel htmlFor={`journal-account-${row.rowId}`}>Account</FieldLabel>
            <select id={`journal-account-${row.rowId}`} value={row.accountId} required onChange={(event) => updateLine(row.rowId, { accountId: event.target.value })} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">
              <option value="">Choose account</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2 xl:col-span-4">
            <FieldLabel htmlFor={`journal-description-${row.rowId}`}>Line note</FieldLabel>
            <Input id={`journal-description-${row.rowId}`} maxLength={240} value={row.description} onChange={(event) => updateLine(row.rowId, { description: event.target.value })} placeholder="Optional reference or context" />
          </div>
          <div className="xl:col-span-2">
            <FieldLabel htmlFor={`journal-debit-${row.rowId}`}>Debit (ETB)</FieldLabel>
            <Input id={`journal-debit-${row.rowId}`} inputMode="decimal" min="0" step="0.01" type="number" value={row.debit} onChange={(event) => updateLine(row.rowId, { debit: event.target.value, ...(event.target.value ? { credit: "" } : {}) })} placeholder="0.00" />
          </div>
          <div className="xl:col-span-2">
            <FieldLabel htmlFor={`journal-credit-${row.rowId}`}>Credit (ETB)</FieldLabel>
            <Input id={`journal-credit-${row.rowId}`} inputMode="decimal" min="0" step="0.01" type="number" value={row.credit} onChange={(event) => updateLine(row.rowId, { credit: event.target.value, ...(event.target.value ? { debit: "" } : {}) })} placeholder="0.00" />
          </div>
        </div>
        {rows.length > 2 ? <button type="button" onClick={() => setRows((current) => current.filter((item) => item.rowId !== row.rowId))} className="mt-3 text-xs font-semibold text-rose-700 hover:underline">Remove line {index + 1}</button> : null}
      </fieldset>)}
    </div>

    <input type="hidden" name="journalLines" value={serializedLines} />
    <div className="flex flex-col justify-between gap-3 rounded-lg bg-slate-50 p-3 sm:flex-row sm:items-center sm:px-4">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="font-medium text-[var(--betanor-navy)]">Debits: {formatEtb(Number(debitTotal) / 100)}</span>
        <span className="font-medium text-[var(--betanor-navy)]">Credits: {formatEtb(Number(creditTotal) / 100)}</span>
        <span aria-live="polite" className={balanced ? "font-semibold text-emerald-700" : "font-medium text-amber-800"}>{balanced ? "Balanced" : "Add complete lines and make the totals match"}</span>
      </div>
      <button type="button" onClick={() => setRows((current) => current.length < 100 ? [...current, blankLine(crypto.randomUUID())] : current)} disabled={rows.length >= 100} className="self-start rounded-md border border-[var(--betanor-border)] bg-white px-3 py-2 text-xs font-semibold text-[var(--betanor-blue)] disabled:opacity-50 sm:self-auto">+ Add journal line</button>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={!balanced}>{submitLabel}</Button>
      {cancelHref ? <Link className="text-sm font-medium text-[var(--betanor-muted)] hover:underline" href={cancelHref}>Cancel</Link> : null}
    </div>
  </form>;
}
