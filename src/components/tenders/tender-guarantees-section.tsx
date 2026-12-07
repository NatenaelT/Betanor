"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { useAppDialog } from "@/components/ui/app-dialog-provider";

type Guarantee = {
  id: string;
  guarantee_type: string;
  reference_number: string;
  financial_institution: string | null;
  amount: number;
  currency_code: string;
  issue_date: string | null;
  expiry_date: string | null;
  beneficiary: string | null;
  purpose: string | null;
  status: string;
  release_return_date: string | null;
  notes: string | null;
};

const guaranteeTypes = [
  ["CPO", "CPO"],
  ["BANK_GUARANTEE", "Bank guarantee"],
  ["BID_SECURITY", "Bid security"],
  ["PERFORMANCE_GUARANTEE", "Performance guarantee"],
  ["ADVANCE_PAYMENT_GUARANTEE", "Advance payment guarantee"],
  ["OTHER_GUARANTEE", "Other guarantee"],
];

const guaranteeStatuses = [
  ["REQUESTED", "Requested"],
  ["IN_PREPARATION", "In preparation"],
  ["ISSUED", "Issued"],
  ["SUBMITTED", "Submitted"],
  ["ACTIVE", "Active"],
  ["EXPIRING_SOON", "Expiring soon"],
  ["RETURNED", "Returned"],
  ["RELEASED", "Released"],
  ["EXPIRED", "Expired"],
  ["CANCELLED", "Cancelled"],
];

function fieldPayload(form: FormData) {
  return {
    guaranteeType: form.get("guaranteeType"),
    referenceNumber: form.get("referenceNumber"),
    financialInstitution: form.get("financialInstitution"),
    amount: form.get("amount"),
    currencyCode: form.get("currencyCode"),
    issueDate: form.get("issueDate"),
    expiryDate: form.get("expiryDate"),
    beneficiary: form.get("beneficiary"),
    purpose: form.get("purpose"),
    status: form.get("status"),
    releaseReturnDate: form.get("releaseReturnDate"),
    notes: form.get("notes"),
  };
}

export function TenderGuaranteesSection({ tenderId, guarantees, canManage, locked }: {
  tenderId: string;
  guarantees: Guarantee[];
  canManage: boolean;
  locked: boolean;
}) {
  const router = useRouter();
  const { confirm } = useAppDialog();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(event: React.FormEvent<HTMLFormElement>, action: "create" | "update", id?: string) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/tenders/${tenderId}/guarantees`, {
        method: action === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(action === "update" ? { id } : {}), ...fieldPayload(new FormData(event.currentTarget)) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(result.error || "The guarantee could not be saved.");
        return;
      }
      setMessage(action === "create" ? "Guarantee added." : "Guarantee updated.");
      router.refresh();
    } catch {
      setMessage("Could not connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(guarantee: Guarantee) {
    if (!["REQUESTED", "IN_PREPARATION"].includes(guarantee.status)) return;
    const approved = await confirm({
      title: "Cancel draft guarantee?",
      description: `Cancel ${guarantee.reference_number}? This keeps the record for reference and marks it cancelled. Issued securities must be marked returned, released, or cancelled so their history is retained.`,
      confirmLabel: "Cancel guarantee",
      destructive: true,
    });
    if (!approved) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/tenders/${tenderId}/guarantees`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: guarantee.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(result.error || "The guarantee could not be cancelled.");
        return;
      }
      setMessage("Draft guarantee cancelled.");
      router.refresh();
    } catch {
      setMessage("Could not connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function fields(guarantee?: Guarantee) {
    const prefix = guarantee ? `guarantee-${guarantee.id}` : "new-guarantee";
    return <>
      <div><FieldLabel required htmlFor={`${prefix}-reference`}>Reference number</FieldLabel><Input id={`${prefix}-reference`} name="referenceNumber" defaultValue={guarantee?.reference_number ?? ""} required maxLength={120} /></div>
      <div><FieldLabel required htmlFor={`${prefix}-type`}>Security type</FieldLabel><select id={`${prefix}-type`} name="guaranteeType" defaultValue={guarantee?.guarantee_type ?? "CPO"} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{guaranteeTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      <div><FieldLabel htmlFor={`${prefix}-institution`}>Bank / institution</FieldLabel><Input id={`${prefix}-institution`} name="financialInstitution" defaultValue={guarantee?.financial_institution ?? ""} maxLength={240} /></div>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2"><div><FieldLabel required htmlFor={`${prefix}-amount`}>Amount</FieldLabel><Input id={`${prefix}-amount`} name="amount" type="number" min="0" step="0.01" defaultValue={guarantee?.amount ?? "0"} required /></div><div><FieldLabel htmlFor={`${prefix}-currency`}>Currency</FieldLabel><Input id={`${prefix}-currency`} name="currencyCode" maxLength={3} defaultValue={guarantee?.currency_code ?? "ETB"} /></div></div>
      <div><FieldLabel htmlFor={`${prefix}-issue`}>Issue date</FieldLabel><Input id={`${prefix}-issue`} name="issueDate" type="date" defaultValue={guarantee?.issue_date ?? ""} /></div>
      <div><FieldLabel htmlFor={`${prefix}-expiry`}>Expiry date</FieldLabel><Input id={`${prefix}-expiry`} name="expiryDate" type="date" defaultValue={guarantee?.expiry_date ?? ""} /></div>
      <div><FieldLabel htmlFor={`${prefix}-beneficiary`}>Beneficiary</FieldLabel><Input id={`${prefix}-beneficiary`} name="beneficiary" defaultValue={guarantee?.beneficiary ?? ""} maxLength={240} /></div>
      <div><FieldLabel htmlFor={`${prefix}-purpose`}>Purpose</FieldLabel><Input id={`${prefix}-purpose`} name="purpose" defaultValue={guarantee?.purpose ?? ""} maxLength={500} /></div>
      <div><FieldLabel htmlFor={`${prefix}-status`}>Status</FieldLabel><select id={`${prefix}-status`} name="status" defaultValue={guarantee?.status ?? "REQUESTED"} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{guaranteeStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      <div><FieldLabel htmlFor={`${prefix}-return-date`}>Return / release date</FieldLabel><Input id={`${prefix}-return-date`} name="releaseReturnDate" type="date" defaultValue={guarantee?.release_return_date ?? ""} /></div>
      <div className="sm:col-span-2"><FieldLabel htmlFor={`${prefix}-notes`}>Notes</FieldLabel><textarea id={`${prefix}-notes`} name="notes" defaultValue={guarantee?.notes ?? ""} rows={2} maxLength={2000} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" /></div>
    </>;
  }

  return <Card className="p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[var(--betanor-navy)]">CPO & bank guarantees</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Track the reference, amount, bank, dates, beneficiary, and current status.</p></div><span className="text-xs text-[var(--betanor-muted)]">{guarantees.length} record{guarantees.length === 1 ? "" : "s"}</span></div>
    {guarantees.length ? <div className="mt-4 space-y-3">{guarantees.map((guarantee) => <article key={guarantee.id} className="rounded-lg border border-[var(--betanor-border)] p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold text-[var(--betanor-navy)]">{guarantee.guarantee_type.replaceAll("_", " ")} · {guarantee.reference_number}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{guarantee.financial_institution || "Institution not recorded"}{guarantee.beneficiary ? ` · For ${guarantee.beneficiary}` : ""}</p></div><Badge tone={["ACTIVE", "ISSUED", "SUBMITTED"].includes(guarantee.status) ? "success" : ["EXPIRED", "CANCELLED"].includes(guarantee.status) ? "danger" : "warning"}>{guarantee.status.replaceAll("_", " ")}</Badge></div>
      <div className="mt-3 grid gap-2 text-sm text-[var(--betanor-navy)] sm:grid-cols-3"><p className="font-semibold">{guarantee.currency_code || "ETB"} {Number(guarantee.amount).toLocaleString("en-ET", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p><p className="text-xs text-[var(--betanor-muted)]">Issued: {guarantee.issue_date || "not recorded"}</p><p className="text-xs text-[var(--betanor-muted)]">Expires: {guarantee.expiry_date || "not recorded"}</p></div>
      {guarantee.purpose || guarantee.notes ? <p className="mt-2 whitespace-pre-wrap text-xs text-[var(--betanor-muted)]">{guarantee.purpose ? `${guarantee.purpose}${guarantee.notes ? " · " : ""}` : ""}{guarantee.notes || ""}</p> : null}
      {canManage && !locked ? <details className="mt-3 border-t border-[var(--betanor-border)] pt-3"><summary className="cursor-pointer text-xs font-semibold text-[var(--betanor-blue)]">Update guarantee</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event, "update", guarantee.id)}>{fields(guarantee)}<div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Button type="submit" size="sm" variant="outline" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>{["REQUESTED", "IN_PREPARATION"].includes(guarantee.status) ? <Button type="button" size="sm" variant="outline" disabled={busy} className="border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => void remove(guarantee)}>Cancel draft</Button> : <span className="text-xs text-[var(--betanor-muted)]">Use the status to retain issued guarantee history.</span>}</div></form></details> : null}
    </article>)}</div> : <p className="mt-4 text-sm text-[var(--betanor-muted)]">No guarantees recorded.</p>}
    {canManage && !locked ? <details className="mt-5 border-t border-[var(--betanor-border)] pt-4"><summary className="cursor-pointer text-sm font-semibold text-[var(--betanor-blue)]">Add CPO or guarantee</summary><form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event, "create")}>{fields()}<div className="sm:col-span-2"><Button type="submit" size="sm" disabled={busy}>{busy ? "Saving…" : "Add guarantee"}</Button></div></form></details> : null}
    {message ? <p className="mt-3 text-sm text-[var(--betanor-muted)]" role="status">{message}</p> : null}
  </Card>;
}
