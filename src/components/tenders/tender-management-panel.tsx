"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { TenderRegistrationForm } from "@/components/tenders/tender-registration-form";
import { TenderViewDialog } from "@/components/tenders/tender-view-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { tenderCategories, tenderStatuses } from "@/lib/tender-registration";

type Tender = {
  id: string;
  reference_number: string;
  title: string;
  procuring_organization?: string | null;
  status: string;
  submission_deadline?: string | null;
  estimated_value?: number | null;
  currency_code?: string | null;
  source_type?: string | null;
  source_name?: string | null;
  category?: string | null;
  ai_compatibility_score?: number | null;
  [key: string]: unknown;
};

function statusTone(status: string) {
  if (["SUBMITTED", "AWARDED"].includes(status)) return "success" as const;
  if (["READY_FOR_SUBMISSION", "GO_NO_GO"].includes(status)) return "warning" as const;
  if (["LOST", "CANCELLED"].includes(status)) return "danger" as const;
  return "info" as const;
}

function decisionLabel(status: string) {
  if (status === "DRAFT") return "Not started";
  if (status === "GO_NO_GO") return "Pending review";
  return "Not recorded separately";
}

function deadlineLabel(deadline?: string | null) {
  if (!deadline) return "Not set";
  const date = new Date(deadline);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa", dateStyle: "medium", timeStyle: "short" }) : "Not set";
}

export function TenderManagementPanel({
  tenders,
  departments,
  canCreate,
  canEdit,
  canDelete,
  query,
  statusFilter,
  categoryFilter,
  sourceFilter,
  sort,
  direction,
  page,
  pageSize,
  pageCount,
  totalCount,
  summaryCounts,
  loadError = false,
}: {
  tenders: Tender[];
  departments: Array<{ id: string; name: string }>;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  query: string;
  statusFilter: string;
  categoryFilter: string;
  sourceFilter: string;
  sort: string;
  direction: string;
  page: number;
  pageSize: number;
  pageCount: number;
  totalCount: number;
  summaryCounts: { open: number; deadlines: number; submitted: number };
  loadError?: boolean;
}) {
  const router = useRouter();
  const { confirm } = useAppDialog();
  const [createOpen, setCreateOpen] = useState(false);
  const [viewTender, setViewTender] = useState<Tender | null>(null);
  const [message, setMessage] = useState("");
  const [deletingTenderId, setDeletingTenderId] = useState<string | null>(null);

  async function deleteTender(tender: Tender) {
    const approved = await confirm({
      title: "Delete draft tender?",
      description: `Delete “${tender.reference_number} · ${tender.title}”? Only draft tenders can be deleted. Other statuses remain in history. Remove checklist attachments first.`,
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
      setViewTender(null);
      setMessage("Tender deleted.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete tender.");
    } finally {
      setDeletingTenderId(null);
    }
  }

  function pageHref(nextPage: number) {
    const params = new URLSearchParams();
    params.set("page", String(nextPage));
    params.set("size", String(pageSize));
    if (query) params.set("q", query);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    if (sourceFilter !== "all") params.set("source", sourceFilter);
    params.set("sort", sort);
    params.set("direction", direction);
    return `/workspace/tenders?${params.toString()}`;
  }

  const firstResult = totalCount ? (page - 1) * pageSize + 1 : 0;
  const lastResult = totalCount ? Math.min(firstResult + tenders.length - 1, totalCount) : 0;

  return <>
    <section className="mt-7 grid gap-3 sm:grid-cols-3">
      {[["Open pipeline", summaryCounts.open], ["Deadlines set", summaryCounts.deadlines], ["Submitted / awarded", summaryCounts.submitted]].map(([label, count]) => <Card key={String(label)} className="p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--betanor-muted)]">{label}</p>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--betanor-navy)]">{count}</p>
      </Card>)}
    </section>

    {canCreate ? <Card className="mt-5 overflow-hidden">
      <button type="button" onClick={() => setCreateOpen((open) => !open)} aria-expanded={createOpen} className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition hover:bg-slate-50 sm:px-5">
        <span><span className="block font-semibold text-[var(--betanor-navy)]">Register a tender</span><span className="mt-1 block text-sm text-[var(--betanor-muted)]">Review, complete, and register crawled or manually entered procurement data.</span></span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--betanor-border)] text-lg text-[var(--betanor-navy)]">{createOpen ? "−" : "+"}</span>
      </button>
      {createOpen ? <div className="border-t border-[var(--betanor-border)] bg-slate-50/50 p-4 sm:p-5"><TenderRegistrationForm mode="create" departments={departments} onCancel={() => setCreateOpen(false)} onSaved={(tender) => { setCreateOpen(false); setViewTender(tender as Tender); router.refresh(); }} /></div> : null}
    </Card> : null}

    <Card className="mt-5 overflow-hidden">
      <div className="border-b border-[var(--betanor-border)] bg-white px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Registered tender list</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{loadError ? "The register could not be loaded." : totalCount ? `Showing ${firstResult}–${lastResult} of ${totalCount} tenders` : "No matching tenders"}</p></div><span className="text-xs text-[var(--betanor-muted)]">Page {page} of {pageCount}</span></div>
        <form method="get" action="/workspace/tenders" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <Input aria-label="Search tenders" name="q" defaultValue={query} maxLength={80} placeholder="Search title, organization, reference" className="sm:col-span-2 xl:col-span-2" />
          <select aria-label="Filter tenders by status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All statuses</option>{tenderStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <select aria-label="Filter tenders by category" name="category" defaultValue={categoryFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All categories</option>{tenderCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
          <select aria-label="Filter tenders by source" name="source" defaultValue={sourceFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All sources</option><option value="MANUAL">Manual</option><option value="CRAWLED">Crawler import</option></select>
          <select aria-label="Sort tenders by" name="sort" defaultValue={sort} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="deadline">Deadline</option><option value="title">Title</option><option value="organization">Organization</option><option value="score">AI score</option><option value="created">Recently created</option></select>
          <select aria-label="Sort direction" name="direction" defaultValue={direction} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="asc">Ascending</option><option value="desc">Descending</option></select>
          <select aria-label="Rows per page" name="size" defaultValue={String(pageSize)} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="10">10 per page</option><option value="25">25 per page</option><option value="50">50 per page</option><option value="100">100 per page</option></select>
          <div className="flex gap-2 xl:col-span-8"><Button type="submit" size="sm">Apply filters</Button><Link href="/workspace/tenders" className="inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-xs font-semibold text-[var(--betanor-muted)] hover:bg-slate-50">Clear</Link></div>
        </form>
      </div>

      {message ? <p role="status" className="border-b border-[var(--betanor-border)] bg-blue-50 px-4 py-2 text-sm text-blue-900">{message}</p> : null}
      {loadError ? <p role="alert" className="p-5 text-sm text-rose-800">Tender records are temporarily unavailable. Refresh the page to retry.</p> : tenders.length ? <>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[680px] table-fixed text-left text-sm">
            <thead className="border-b border-[var(--betanor-border)] bg-slate-50 text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]"><tr><th className="w-[31%] px-3 py-3 sm:px-4">Tender title</th><th className="w-[24%] px-3 py-3 sm:px-4">Organization</th><th className="w-[19%] px-3 py-3 sm:px-4">Reference</th><th className="w-[15%] px-3 py-3 sm:px-4">Deadline</th><th className="w-[11%] px-3 py-3 sm:px-4">Decision</th></tr></thead>
            <tbody className="divide-y divide-[var(--betanor-border)]">{tenders.map((tender) => <tr key={tender.id} tabIndex={0} aria-label={`View tender ${tender.title}`} aria-haspopup="dialog" onClick={() => setViewTender(tender)} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setViewTender(tender); } }} className="cursor-pointer align-top transition-colors hover:bg-blue-50/40 focus-visible:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--betanor-blue)]" title="Open tender details">
              <td className="break-words px-3 py-3 sm:px-4"><Badge tone={statusTone(tender.status)}>{tender.status.replaceAll("_", " ")}</Badge><button type="button" onClick={(event) => { event.stopPropagation(); setViewTender(tender); }} className="mt-2 block max-w-full text-left font-semibold text-[var(--betanor-navy)] hover:text-[var(--betanor-blue)] focus-visible:underline">{tender.title}</button></td>
              <td className="break-words px-3 py-3 text-[var(--betanor-text)] sm:px-4">{tender.procuring_organization || "—"}</td>
              <td className="break-all px-3 py-3 font-medium text-[var(--betanor-navy)] sm:px-4">{tender.reference_number}</td>
              <td className="break-words px-3 py-3 text-[var(--betanor-text)] sm:px-4">{deadlineLabel(tender.submission_deadline)}</td>
              <td className="px-3 py-3 sm:px-4"><span className="inline-flex max-w-full whitespace-normal rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[var(--betanor-navy)]">{decisionLabel(tender.status)}</span></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="divide-y divide-[var(--betanor-border)] sm:hidden">{tenders.map((tender) => <article key={tender.id} tabIndex={0} aria-label={`View tender ${tender.title}`} onClick={() => setViewTender(tender)} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setViewTender(tender); } }} className="cursor-pointer space-y-3 p-4 transition-colors hover:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--betanor-blue)]">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(tender.status)}>{tender.status.replaceAll("_", " ")}</Badge><span className="text-xs text-[var(--betanor-muted)]">{tender.reference_number}</span></div>
          <button type="button" onClick={(event) => { event.stopPropagation(); setViewTender(tender); }} className="block text-left text-base font-semibold text-[var(--betanor-navy)] focus-visible:underline">{tender.title}</button>
          <p className="text-sm text-[var(--betanor-muted)]">{tender.procuring_organization || "Organization not recorded"}</p>
          <dl className="grid grid-cols-1 gap-x-3 gap-y-2 text-xs min-[380px]:grid-cols-2"><div className="min-w-0"><dt className="text-[var(--betanor-muted)]">Deadline</dt><dd className="mt-0.5 break-words font-medium text-[var(--betanor-navy)]">{deadlineLabel(tender.submission_deadline)}</dd></div><div className="min-w-0"><dt className="text-[var(--betanor-muted)]">Decision status</dt><dd className="mt-0.5 break-words font-medium text-[var(--betanor-navy)]">{decisionLabel(tender.status)}</dd></div></dl>
        </article>)}</div>
      </> : <p className="px-5 py-12 text-center text-sm text-[var(--betanor-muted)]">{query || statusFilter !== "all" || categoryFilter !== "all" || sourceFilter !== "all" ? "No tenders match these filters." : "No tenders are registered yet."}</p>}

      <nav aria-label="Tender pagination" className="flex flex-col gap-3 border-t border-[var(--betanor-border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <span className="text-xs text-[var(--betanor-muted)]">{totalCount ? `Showing ${firstResult}–${lastResult} of ${totalCount} · Page ${page} of ${pageCount}` : "0 records"}</span>
        <div className="flex gap-2">
          {page > 1 ? <Link href={pageHref(page - 1)} prefetch={false} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Previous</Link> : <span className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs text-[var(--betanor-muted)] opacity-50">Previous</span>}
          {page < pageCount ? <Link href={pageHref(page + 1)} prefetch={false} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Next</Link> : <span className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs text-[var(--betanor-muted)] opacity-50">Next</span>}
        </div>
      </nav>
    </Card>

    {viewTender ? <TenderViewDialog tender={viewTender} canEdit={canEdit} canDelete={canDelete} isDeleting={deletingTenderId === viewTender.id} onClose={() => setViewTender(null)} onDelete={(tender) => void deleteTender(tender as Tender)} /> : null}
  </>;
}
