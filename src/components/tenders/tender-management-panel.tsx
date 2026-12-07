"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { useAppDialog } from "@/components/ui/app-dialog-provider";

type Tender = {
  id: string;
  reference_number: string;
  title: string;
  procuring_organization?: string | null;
  status: string;
  submission_deadline?: string | null;
  estimated_value?: number | null;
  currency_code?: string | null;
};

function statusTone(status: string) {
  if (["SUBMITTED", "AWARDED"].includes(status)) return "success" as const;
  if (["READY_FOR_SUBMISSION", "GO_NO_GO"].includes(status)) return "warning" as const;
  if (["LOST", "CANCELLED"].includes(status)) return "danger" as const;
  return "info" as const;
}

export function TenderManagementPanel({
  tenders,
  canCreate,
  canEdit,
  canDelete,
  query,
  statusFilter,
  page,
  totalCount,
  summaryCounts,
}: {
  tenders: Tender[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  query: string;
  statusFilter: string;
  page: number;
  totalCount: number;
  summaryCounts: { open: number; deadlines: number; submitted: number };
}) {
  const router = useRouter();
  const { confirm } = useAppDialog();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingTenderId, setDeletingTenderId] = useState<string | null>(null);

  async function create(form: HTMLFormElement) {
    setSaving(true);
    setMessage("");
    const body = Object.fromEntries(new FormData(form).entries());
    const response = await fetch("/api/tenders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: body.title,
        referenceNumber: body.referenceNumber,
        procuringOrganization: body.procuringOrganization,
        tenderType: body.tenderType,
        estimatedValue: body.estimatedValue,
        submissionDeadline: body.submissionDeadline,
      }),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) {
      setMessage(data.error || "Could not create tender.");
      return;
    }
    router.push(`/workspace/tenders/${data.tender.id}`);
  }

  async function deleteTender(tender: Tender) {
    const approved = await confirm({
      title: "Delete tender?",
      description: `Delete “${tender.reference_number} · ${tender.title}”? Submitted tenders are protected. Remove any checklist attachments first; related tender records will be removed according to their database relationships.`,
      confirmLabel: "Delete tender",
      destructive: true,
    });
    if (!approved) return;
    setMessage("");
    setDeletingTenderId(tender.id);
    try {
      const response = await fetch(`/api/tenders/${tender.id}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not delete tender.");
      setMessage("Tender deleted.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete tender.");
    } finally {
      setDeletingTenderId(null);
    }
  }

  const statuses = [
    ["DRAFT", "Draft"], ["GO_NO_GO", "Go / no-go"], ["IN_PROGRESS", "In progress"],
    ["READY_FOR_SUBMISSION", "Ready for submission"], ["SUBMITTED", "Submitted"],
    ["UNDER_EVALUATION", "Under evaluation"], ["AWARDED", "Awarded"], ["LOST", "Lost"], ["CANCELLED", "Cancelled"],
  ];
  const firstResult = totalCount ? (page - 1) * 24 + 1 : 0;

  return <>
    <section className="mt-8 grid gap-3 sm:grid-cols-3">
      {[
        ["Open pipeline", summaryCounts.open],
        ["Deadlines set", summaryCounts.deadlines],
        ["Submitted / awarded", summaryCounts.submitted],
      ].map(([label, count]) => <Card key={String(label)} className="p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--betanor-muted)]">{label}</p>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--betanor-navy)]">{count}</p>
      </Card>)}
    </section>

    {canCreate ? <Card className="mt-6 overflow-hidden">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-slate-50 sm:px-6">
        <span><span className="block font-semibold text-[var(--betanor-navy)]">Create a tender</span><span className="mt-1 block text-sm text-[var(--betanor-muted)]">Start a controlled tender workspace for requirements, proposal work, guarantees, and submission.</span></span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--betanor-border)] text-lg text-[var(--betanor-navy)]">{open ? "−" : "+"}</span>
      </button>
      {open ? <form className="grid gap-4 border-t border-[var(--betanor-border)] bg-slate-50/70 p-5 sm:grid-cols-2 sm:p-6" onSubmit={(event) => { event.preventDefault(); void create(event.currentTarget); }}>
        <div><FieldLabel required htmlFor="tender-title">Tender title</FieldLabel><Input id="tender-title" name="title" required maxLength={300} /></div>
        <div><FieldLabel htmlFor="tender-reference">Reference number</FieldLabel><Input id="tender-reference" name="referenceNumber" placeholder="BTNR-TND-2026-00001" /></div>
        <div><FieldLabel htmlFor="tender-org">Procuring organization</FieldLabel><Input id="tender-org" name="procuringOrganization" /></div>
        <div><FieldLabel htmlFor="tender-type">Tender type</FieldLabel><Input id="tender-type" name="tenderType" placeholder="Open tender, RFQ, framework…" /></div>
        <div><FieldLabel htmlFor="tender-value">Estimated value (ETB)</FieldLabel><Input id="tender-value" name="estimatedValue" type="number" min="0" step="0.01" /></div>
        <div><FieldLabel htmlFor="tender-deadline">Submission deadline</FieldLabel><Input id="tender-deadline" name="submissionDeadline" type="datetime-local" /></div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create tender"}</Button>{message ? <span className="text-sm text-[var(--betanor-danger)]" role="alert">{message}</span> : null}</div>
      </form> : null}
    </Card> : null}

    <Card className="mt-6 overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-[var(--betanor-border)] bg-white px-5 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div><h2 className="font-semibold text-[var(--betanor-navy)]">Tender pipeline</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{totalCount ? `Showing ${firstResult}–${Math.min(firstResult + tenders.length - 1, totalCount)} of ${totalCount}` : "No matching tenders"} · search covers every tender you can access.</p></div>
        <form method="get" action="/workspace/tenders" className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_12rem_auto_auto]">
          <Input aria-label="Search tenders" name="q" defaultValue={query} maxLength={80} placeholder="Search reference, title, organization" />
          <select aria-label="Filter tenders by status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All statuses</option>{statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <Button type="submit" variant="outline">Apply</Button>
          <Link href="/workspace/tenders" className="inline-flex min-h-10 items-center justify-center rounded-lg px-3 text-xs font-semibold text-[var(--betanor-muted)] hover:bg-slate-50">Clear</Link>
        </form>
      </div>
      {tenders.length ? <div className="divide-y divide-[var(--betanor-border)]">{tenders.map((tender) => <article key={tender.id} className="grid gap-4 px-5 py-4 transition hover:bg-blue-50/20 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(tender.status)}>{tender.status.replaceAll("_", " ")}</Badge><span className="text-xs text-[var(--betanor-muted)]">{tender.reference_number}</span></div><Link href={`/workspace/tenders/${tender.id}`} className="mt-2 block truncate font-semibold text-[var(--betanor-navy)] hover:text-[var(--betanor-blue)]">{tender.title}</Link><p className="mt-1 text-xs text-[var(--betanor-muted)]">{tender.procuring_organization || "Organization not recorded"}</p></div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end"><div className="text-left text-xs text-[var(--betanor-muted)] sm:text-right"><p>{tender.submission_deadline ? new Date(tender.submission_deadline).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" }) : "Deadline not set"}</p><p className="mt-1">{tender.estimated_value ? `${tender.currency_code || "ETB"} ${Number(tender.estimated_value).toLocaleString("en-ET")}` : "Value not set"}</p></div><Link href={`/workspace/tenders/${tender.id}`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-white">{canEdit && tender.status !== "SUBMITTED" ? "Open & edit" : "Open tender"} →</Link>{canDelete && tender.status !== "SUBMITTED" ? <Button type="button" variant="outline" size="sm" disabled={deletingTenderId === tender.id} className="border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => void deleteTender(tender)}>{deletingTenderId === tender.id ? "Deleting…" : "Delete"}</Button> : null}</div>
      </article>)}</div> : <p className="px-5 py-12 text-center text-sm text-[var(--betanor-muted)]">{query || statusFilter !== "all" ? "No tenders match these filters." : "No tenders are visible yet."}</p>}
      {message ? <p role="status" className="border-t border-[var(--betanor-border)] px-5 py-3 text-sm text-[var(--betanor-muted)]">{message}</p> : null}
    </Card>
  </>;
}
