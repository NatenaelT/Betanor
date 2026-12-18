"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type EmployeeRelation = { first_name?: string; last_name?: string; employee_number?: string } | { first_name?: string; last_name?: string; employee_number?: string }[];
type Slip = { id: string; employee_id: string; gross_pay: number; deductions: number; net_pay: number; currency_code: string; taxable_allowances?: number; nontaxable_allowances?: number; commission_total?: number; income_tax?: number; employee_pension?: number; employer_pension?: number; other_deductions?: number; employees?: EmployeeRelation | null };
type PayrollRow = Slip & { gross_pay: number; deductions: number; net_pay: number };

function employeeFor(slip: Slip) { return Array.isArray(slip.employees) ? slip.employees[0] : slip.employees; }
function spreadsheetRows(slips: Slip[]): PayrollRow[] {
  return slips.map((slip) => ({ ...slip, gross_pay: Number(slip.gross_pay ?? 0), deductions: Number(slip.deductions ?? 0), net_pay: Number(slip.net_pay ?? 0) }));
}
function amount(value: unknown) { return Number(value ?? 0).toFixed(2); }

export function PayrollSpreadsheet({ cycleId, editable, slips }: { cycleId: string; editable: boolean; slips: Slip[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [changes, setChanges] = useState<Record<string, Partial<PayrollRow>>>({});
  const rows = useMemo(() => spreadsheetRows(slips).map((slip) => {
    const change = changes[slip.id];
    const grossPay = Number(change?.gross_pay ?? slip.gross_pay);
    const deductions = Number(change?.deductions ?? slip.deductions);
    return { ...slip, ...change, gross_pay: grossPay, deductions, net_pay: grossPay - deductions };
  }), [slips, changes]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);

  function setValue(id: string, field: "gross_pay" | "deductions", rawValue: string) {
    const parsed = rawValue === "" ? 0 : Number(rawValue);
    setChanges((current) => ({ ...current, [id]: { ...current[id], [field]: Number.isFinite(parsed) ? parsed : 0 } }));
  }

  async function save() {
    setSaving(true); setMessage("");
    try {
      const response = await fetch(`/api/payroll/cycles/${cycleId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payslips: rows.map((row) => ({ id: row.id, grossPay: row.gross_pay, deductions: row.deductions })) }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(payload.error || "Could not save payroll."); return; }
      setChanges({});
      setMessage(`Saved ${payload.updatedCount ?? rows.length} payroll rows. Tax and pension were recalculated.`);
      router.refresh();
    } catch { setMessage("Could not reach the payroll service. Try again."); }
    finally { setSaving(false); }
  }

  async function importWorkbook(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setImporting(true); setMessage("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(`/api/payroll/cycles/${cycleId}/import`, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(payload.error || "Could not import this workbook."); return; }
      setChanges({});
      setMessage(`Imported ${payload.importedCount ?? 0} rows from ${payload.fileName || file.name}. Statutory deductions will recalculate on save.`);
      router.refresh();
    } catch { setMessage("Could not reach the payroll service. Try again."); }
    finally { setImporting(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  return <section aria-label="Payroll spreadsheet" className="mt-4">
    {editable ? <div className="mb-3 flex flex-col justify-between gap-3 rounded-lg bg-slate-50 p-3 sm:flex-row sm:items-center"><div className="max-w-2xl"><p className="text-sm font-semibold text-[var(--betanor-navy)]">Edit this draft in the portal or in Excel</p><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Change gross pay and total deductions. The server recalculates Ethiopian income tax, pension and net pay using the effective payroll rules. Keep Employee ID unchanged; formulas are not imported.</p></div><div className="flex flex-wrap gap-2"><a className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--betanor-field-border)] bg-white px-3 text-xs font-semibold text-[var(--betanor-navy)] hover:border-[var(--betanor-blue)]" href={`/api/payroll/cycles/${cycleId}/export/xlsx`}>Download Excel workbook</a><input ref={fileRef} id={`payroll-import-${cycleId}`} type="file" accept=".xlsx,.xls,.csv" onChange={importWorkbook} className="sr-only" /><Button type="button" size="sm" onClick={() => fileRef.current?.click()} disabled={importing || saving}>{importing ? "Importing…" : "Upload Excel file"}</Button></div></div> : null}
    <div className="overflow-x-auto rounded-lg border border-[var(--betanor-border)]" tabIndex={0} aria-label="Payroll rows. Scroll horizontally to view all columns."><table className="w-full min-w-[1120px] text-left text-xs"><thead className="bg-slate-50 text-[var(--betanor-muted)]"><tr>{["Employee", "Employee ID", "Gross pay", "Taxable allowances", "Commission", "Income tax", "Employee pension", "Total deductions", "Net pay", "Employer pension", "Currency"].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--betanor-border)]">{rows.map((row) => { const employee = employeeFor(row); const invalid = row.gross_pay < 0 || row.deductions < 0 || row.deductions > row.gross_pay; return <tr key={row.id}><td className="whitespace-nowrap px-3 py-2 font-semibold text-[var(--betanor-navy)]">{employee?.first_name} {employee?.last_name}</td><td className="whitespace-nowrap px-3 py-2">{employee?.employee_number || row.employee_id}</td><td className="px-3 py-2">{editable ? <Input aria-label={`Gross pay for ${employee?.first_name ?? "employee"}`} className="h-9 min-h-9 w-28 text-xs" type="number" min="0" max="999999999999.99" step="0.01" value={row.gross_pay} onChange={(event) => setValue(row.id, "gross_pay", event.target.value)} /> : amount(row.gross_pay)}</td><td className="whitespace-nowrap px-3 py-2">{amount(row.taxable_allowances)} <span className="text-slate-400">(+{amount(row.nontaxable_allowances)} untaxed)</span></td><td className="whitespace-nowrap px-3 py-2">{amount(row.commission_total)}</td><td className="whitespace-nowrap px-3 py-2">{amount(row.income_tax)}</td><td className="whitespace-nowrap px-3 py-2">{amount(row.employee_pension)}</td><td className="px-3 py-2">{editable ? <Input aria-label={`Total deductions for ${employee?.first_name ?? "employee"}`} className="h-9 min-h-9 w-28 text-xs" type="number" min="0" max={row.gross_pay} step="0.01" value={row.deductions} onChange={(event) => setValue(row.id, "deductions", event.target.value)} /> : amount(row.deductions)}</td><td className={`whitespace-nowrap px-3 py-2 font-semibold ${invalid ? "text-red-700" : "text-[var(--betanor-navy)]"}`}>{invalid ? "Check amounts" : amount(row.net_pay)}</td><td className="whitespace-nowrap px-3 py-2">{amount(row.employer_pension)}</td><td className="whitespace-nowrap px-3 py-2">{row.currency_code}</td></tr>; })}</tbody></table></div>
    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">{editable ? <Button size="sm" onClick={save} disabled={saving || importing || rows.some((row) => row.gross_pay < 0 || row.deductions < 0 || row.deductions > row.gross_pay)}>{saving ? "Saving…" : "Save payroll"}</Button> : null}<div className="flex flex-wrap gap-2"><a className="rounded-lg border border-[var(--betanor-field-border)] px-3 py-2 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50" href={`/api/payroll/cycles/${cycleId}/export/xlsx`}>Excel</a><a className="rounded-lg border border-[var(--betanor-field-border)] px-3 py-2 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50" href={`/api/payroll/cycles/${cycleId}/export/doc`}>Word</a><a className="rounded-lg border border-[var(--betanor-field-border)] px-3 py-2 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50" href={`/api/payroll/cycles/${cycleId}/export/pdf`}>PDF</a></div>{message ? <span role="status" className="min-w-0 break-words text-xs text-[var(--betanor-muted)]">{message}</span> : null}</div>
  </section>;
}
