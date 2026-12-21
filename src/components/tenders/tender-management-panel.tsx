"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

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
  decision_status?: string | null;
  decision_reason?: string | null;
  decision_at?: string | null;
  archived_at?: string | null;
  archive_reason?: string | null;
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

function decisionLabel(tender: Tender) {
  if (tender.archived_at) return tender.decision_status === "NO_GO" ? "NO-GO · Archived" : "Archived";
  if (tender.decision_status === "GO" || tender.status === "IN_PROGRESS") return "GO · In progress";
  if (tender.status === "DRAFT") return "Not started";
  if (tender.status === "GO_NO_GO") return "Pending review";
  return "Not recorded";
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
  canDecide,
  canArchive,
  canRestore,
  viewFilter,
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
  canDecide: boolean;
  canArchive: boolean;
  canRestore: boolean;
  viewFilter: string;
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
  const { confirm, prompt } = useAppDialog();
  const [createOpen, setCreateOpen] = useState(false);
  const [viewTender, setViewTender] = useState<Tender | null>(null);
  const [message, setMessage] = useState("");
  const [deletingTenderId, setDeletingTenderId] = useState<string | null>(null);
  const [actionTenderId, setActionTenderId] = useState<string | null>(null);
  const [processingTenderId, setProcessingTenderId] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(query);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const filterFormRef = useRef<HTMLFormElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeFilterCount = [query, statusFilter !== "all", categoryFilter !== "all", sourceFilter !== "all"].filter(Boolean).length;

  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  function updateFilters(searchValue = searchDraft) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = null;
    const form = filterFormRef.current;
    if (!form) return;
    const params = new URLSearchParams();
    new FormData(form).forEach((rawValue, key) => {
      if (typeof rawValue !== "string") return;
      const value = rawValue.trim();
      if (value && key !== "q") params.set(key, value);
    });
    const cleanSearch = searchValue.trim();
    if (cleanSearch) params.set("q", cleanSearch);
    const queryString = params.toString();
    router.replace(`/workspace/tenders${queryString ? `?${queryString}` : ""}`, { scroll: false });
  }

  async function deleteTender(tender: Tender) {
    const approved = await confirm({
      title: "Delete draft tender?",
      description: `Delete “${tender.reference_number} · ${tender.title}”? Only undecided active drafts can be permanently deleted. Remove checklist attachments first.`,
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

  async function submitAction(tender: Tender, action: "decision" | "archive" | "restore", body: Record<string, unknown>) {
    const path = action === "decision" ? `/api/tenders/${tender.id}/decision`
      : action === "archive" ? `/api/tenders/${tender.id}/archive`
        : `/api/tenders/${tender.id}/restore`;
    setMessage("");
    setProcessingTenderId(tender.id);
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Tender action could not be completed.");
      setMessage(data.message || "Tender updated.");
      setActionTenderId(null);
      setViewTender(null);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tender action could not be completed.");
    } finally {
      setProcessingTenderId(null);
    }
  }

  async function decideTender(tender: Tender, decision: "GO" | "NO_GO") {
    if (decision === "GO") {
      const approved = await confirm({ title: "Approve tender as GO?", description: "This tender will move into Tender Management. Existing details and attachments will be preserved, and the current checklist will be reused. A checklist will be generated from the recorded requirements if none exists.", confirmLabel: "Approve GO" });
      if (!approved) return;
      await submitAction(tender, "decision", { decision });
      return;
    }
    const reason = await prompt({
      title: "Record NO-GO decision",
      description: "The tender will move to Archived Tenders with its details and attachments preserved.",
      inputLabel: "Decision reason",
      placeholder: "Explain why Betanor will not pursue this tender",
      submitLabel: "Archive as NO-GO",
      validate: (value) => value.trim().length < 3 ? "Enter a clear reason for the NO-GO decision." : value.length > 2000 ? "Keep the reason under 2,000 characters." : null,
    });
    if (reason === null) return;
    await submitAction(tender, "decision", { decision, reason });
  }

  async function archiveTender(tender: Tender) {
    const reason = await prompt({
      title: "Archive tender",
      description: "Archived tenders are removed from active lists and can be restored by authorized management.",
      inputLabel: "Archive reason",
      placeholder: "Add a short reason",
      submitLabel: "Archive tender",
      validate: (value) => value.trim().length < 3 ? "Enter a reason for archiving." : value.length > 2000 ? "Keep the reason under 2,000 characters." : null,
    });
    if (reason === null) return;
    await submitAction(tender, "archive", { reason });
  }

  async function restoreTender(tender: Tender) {
    const approved = await confirm({ title: "Restore archived tender?", description: "The tender will return to its previous workflow stage. A NO-GO tender returns to the GO/NO-GO review queue, with its earlier decision preserved in history.", confirmLabel: "Restore tender" });
    if (!approved) return;
    await submitAction(tender, "restore", {});
  }

  function rowActions(tender: Tender) {
    const archived = Boolean(tender.archived_at);
    const pendingDecision = !archived && tender.status !== "SUBMITTED" && tender.decision_status !== "GO" && tender.decision_status !== "NO_GO" && ["DRAFT", "GO_NO_GO"].includes(tender.status);
    const canManuallyArchive = canArchive && !archived && !["SUBMITTED", "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED"].includes(tender.status);
    return <div className="flex min-w-0 flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
      <button type="button" aria-expanded={actionTenderId === tender.id} aria-label={`Actions for ${tender.title}`} onClick={() => setActionTenderId((current) => current === tender.id ? null : tender.id)} className="inline-flex min-h-8 max-w-full min-w-0 items-center rounded-md border border-[var(--betanor-border)] px-2.5 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-blue-50">Actions <span aria-hidden="true" className="ml-1">⌄</span></button>
      {actionTenderId === tender.id ? <div className="flex min-w-0 max-w-full basis-full flex-wrap gap-1.5 rounded-lg border border-[var(--betanor-border)] bg-white p-2 shadow-sm">
        <Button type="button" size="sm" variant="outline" onClick={() => { setActionTenderId(null); setViewTender(tender); }}>View</Button>
        {canEdit && !archived && tender.status !== "SUBMITTED" ? <Link href={`/workspace/tenders/${tender.id}?edit=1`} onClick={() => setActionTenderId(null)} className="inline-flex min-h-8 items-center rounded-lg border border-[var(--betanor-border)] px-2.5 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Edit</Link> : null}
        {pendingDecision && canDecide ? <><Button type="button" size="sm" variant="secondary" disabled={processingTenderId === tender.id} onClick={() => void decideTender(tender, "GO")}>GO</Button><Button type="button" size="sm" variant="outline" className="border-rose-200 text-rose-800 hover:bg-rose-50" disabled={processingTenderId === tender.id} onClick={() => void decideTender(tender, "NO_GO")}>NO-GO</Button></> : null}
        {canDelete && !archived && tender.status === "DRAFT" && tender.decision_status === "PENDING" ? <Button type="button" size="sm" variant="danger" disabled={deletingTenderId === tender.id} onClick={() => void deleteTender(tender)}>Delete</Button> : null}
        {canManuallyArchive ? <Button type="button" size="sm" variant="outline" onClick={() => void archiveTender(tender)}>Archive</Button> : null}
        {archived && canRestore ? <Button type="button" size="sm" variant="secondary" onClick={() => void restoreTender(tender)}>Restore</Button> : null}
      </div> : null}
    </div>;
  }

  function pageHref(nextPage: number) {
    const params = new URLSearchParams();
    params.set("page", String(nextPage));
    params.set("size", String(pageSize));
    if (query) params.set("q", query);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    if (sourceFilter !== "all") params.set("source", sourceFilter);
    if (viewFilter !== "all") params.set("view", viewFilter);
    params.set("sort", sort);
    params.set("direction", direction);
    return `/workspace/tenders?${params.toString()}`;
  }

  function viewHref(nextView: string) {
    const params = new URLSearchParams();
    params.set("view", nextView);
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

    {canCreate && viewFilter !== "submitted" ? <Card className="mt-5 overflow-hidden">
      <button type="button" onClick={() => setCreateOpen((open) => !open)} aria-expanded={createOpen} className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition hover:bg-slate-50 sm:px-5">
        <span><span className="block font-semibold text-[var(--betanor-navy)]">Register a tender</span><span className="mt-1 block text-sm text-[var(--betanor-muted)]">Review, complete, and register crawled or manually entered procurement data.</span></span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--betanor-border)] text-lg text-[var(--betanor-navy)]">{createOpen ? "−" : "+"}</span>
      </button>
      {createOpen ? <div className="border-t border-[var(--betanor-border)] bg-slate-50/50 p-4 sm:p-5"><TenderRegistrationForm mode="create" departments={departments} onCancel={() => setCreateOpen(false)} onSaved={(tender) => { setCreateOpen(false); setViewTender(tender as Tender); router.refresh(); }} /></div> : null}
    </Card> : null}

    <Card className="mt-5 overflow-hidden">
      <div className="border-b border-[var(--betanor-border)] bg-white px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="font-semibold text-[var(--betanor-navy)]">{viewFilter === "submitted" ? "Submitted tender register" : "Registered tender list"}</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{loadError ? "The register could not be loaded." : totalCount ? `Showing ${firstResult}–${lastResult} of ${totalCount} tenders` : "No matching tenders"}</p></div><span className="text-xs text-[var(--betanor-muted)]">Page {page} of {pageCount}</span></div>
        <nav aria-label="Tender lists" className="mt-4 flex flex-wrap gap-2 border-b border-[var(--betanor-border)] pb-3">
        {[ ["all", "All active"], ["drafts", "Draft Tenders"], ["management", "Tender Management"], ["submitted", "Submitted Tenders"], ["archived", "Archived Tenders"] ].map(([value, label]) => <Link key={value} href={viewHref(value)} prefetch={false} aria-current={viewFilter === value ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold ${viewFilter === value ? "bg-[var(--betanor-navy)] text-white" : "border border-[var(--betanor-border)] text-[var(--betanor-muted)] hover:bg-slate-50"}`}>{label}</Link>)}
        </nav>
        <div className="mt-3 flex items-center justify-between lg:hidden">
          <span className="text-xs text-[var(--betanor-muted)]">Filter the tender list</span>
          <button type="button" aria-label={mobileFiltersOpen ? "Hide tender filters" : "Show tender filters"} aria-expanded={mobileFiltersOpen} aria-controls="tender-filter-controls" onClick={() => setMobileFiltersOpen((open) => !open)} className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition ${activeFilterCount ? "border-[var(--betanor-gold)] bg-amber-50 text-[var(--betanor-navy)]" : "border-[var(--betanor-border)] bg-white text-[var(--betanor-navy)] hover:bg-slate-50"}`}>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4"><path d="M3 4h14l-5.4 6.1v4.4l-3.2 1.7v-6.1L3 4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
            <span>Filters</span>
            {activeFilterCount ? <span className="grid size-5 place-items-center rounded-full bg-[var(--betanor-gold)] text-[10px] font-bold text-[var(--betanor-navy)]">{activeFilterCount}</span> : null}
            <span aria-hidden="true" className={`text-[10px] transition-transform ${mobileFiltersOpen ? "rotate-180" : ""}`}>⌄</span>
          </button>
        </div>
        <form id="tender-filter-controls" ref={filterFormRef} onSubmit={(event) => { event.preventDefault(); updateFilters(); }} className={`${mobileFiltersOpen ? "mt-3 grid" : "hidden"} gap-2 sm:grid-cols-2 lg:mt-4 lg:grid lg:grid-cols-4 2xl:grid-cols-8`}>
          <input type="hidden" name="view" value={viewFilter} />
          <Input aria-label="Search tenders" name="q" value={searchDraft} onChange={(event) => { const value = event.target.value; setSearchDraft(value); if (searchTimer.current) clearTimeout(searchTimer.current); searchTimer.current = setTimeout(() => updateFilters(value), 350); }} maxLength={80} placeholder="Search title, organization, reference" className="sm:col-span-2 2xl:col-span-2" />
          <select aria-label="Filter tenders by status" name="status" value={statusFilter} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All statuses</option>{tenderStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <select aria-label="Filter tenders by category" name="category" value={categoryFilter} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All categories</option>{tenderCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
          <select aria-label="Filter tenders by source" name="source" value={sourceFilter} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="all">All sources</option><option value="MANUAL">Manual</option><option value="CRAWLED">Crawler import</option></select>
          <select aria-label="Sort tenders by" name="sort" value={sort} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="deadline">Deadline</option><option value="title">Title</option><option value="organization">Organization</option><option value="score">AI score</option><option value="created">Recently created</option></select>
          <select aria-label="Sort direction" name="direction" value={direction} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="asc">Ascending</option><option value="desc">Descending</option></select>
          <select aria-label="Rows per page" name="size" value={String(pageSize)} onChange={() => updateFilters()} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-navy)]"><option value="10">10 per page</option><option value="25">25 per page</option><option value="50">50 per page</option><option value="100">100 per page</option></select>
          <div className="flex flex-wrap gap-2 2xl:col-span-8"><Link href={viewFilter === "all" ? "/workspace/tenders" : `/workspace/tenders?view=${viewFilter}`} onClick={() => { if (searchTimer.current) clearTimeout(searchTimer.current); setSearchDraft(""); }} className="inline-flex min-h-9 items-center justify-center rounded-lg px-3 text-xs font-semibold text-[var(--betanor-muted)] hover:bg-slate-50">Clear filters</Link></div>
        </form>
      </div>

      {message ? <p role="status" className="border-b border-[var(--betanor-border)] bg-blue-50 px-4 py-2 text-sm text-blue-900">{message}</p> : null}
      {loadError ? <p role="alert" className="p-5 text-sm text-rose-800">Tender records are temporarily unavailable. Refresh the page to retry.</p> : tenders.length ? <>
        <div className="hidden min-w-0 overflow-visible 2xl:block">
          <table className="w-full min-w-0 table-fixed text-left text-sm">
            <thead className="border-b border-[var(--betanor-border)] bg-slate-50 text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]"><tr><th className="w-[24%] px-3 py-3 sm:px-4">Tender title</th><th className="w-[19%] px-3 py-3 sm:px-4">Organization</th><th className="w-[16%] px-3 py-3 sm:px-4">Reference</th><th className="w-[15%] px-3 py-3 sm:px-4">Deadline</th><th className="w-[14%] px-3 py-3 sm:px-4">Decision</th><th className="w-[12%] px-3 py-3 sm:px-4">Actions</th></tr></thead>
            <tbody className="divide-y divide-[var(--betanor-border)]">{tenders.map((tender) => <tr key={tender.id} tabIndex={0} aria-label={`View tender ${tender.title}`} aria-haspopup="dialog" onClick={() => setViewTender(tender)} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setViewTender(tender); } }} className="cursor-pointer align-top transition-colors hover:bg-blue-50/40 focus-visible:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--betanor-blue)]" title="Open tender details">
              <td className="break-words px-3 py-3 sm:px-4"><Badge tone={tender.archived_at ? "draft" : statusTone(tender.status)}>{tender.archived_at ? "ARCHIVED" : tender.status.replaceAll("_", " ")}</Badge><button type="button" onClick={(event) => { event.stopPropagation(); setViewTender(tender); }} className="mt-2 block max-w-full text-left font-semibold text-[var(--betanor-navy)] hover:text-[var(--betanor-blue)] focus-visible:underline">{tender.title}</button></td>
              <td className="break-words px-3 py-3 text-[var(--betanor-text)] sm:px-4">{tender.procuring_organization || "—"}</td>
              <td className="break-all px-3 py-3 font-medium text-[var(--betanor-navy)] sm:px-4">{tender.reference_number}</td>
              <td className="break-words px-3 py-3 text-[var(--betanor-text)] sm:px-4">{deadlineLabel(tender.submission_deadline)}</td>
              <td className="px-3 py-3 sm:px-4"><span className="inline-flex max-w-full whitespace-normal rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[var(--betanor-navy)]">{decisionLabel(tender)}</span></td>
              <td className="px-3 py-3 sm:px-4">{rowActions(tender)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="divide-y divide-[var(--betanor-border)] 2xl:hidden">{tenders.map((tender) => <article key={tender.id} tabIndex={0} aria-label={`View tender ${tender.title}`} onClick={() => setViewTender(tender)} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setViewTender(tender); } }} className="group cursor-pointer space-y-3 border-l-2 border-transparent p-4 transition-colors hover:border-[var(--betanor-gold)] hover:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--betanor-blue)] sm:p-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2"><Badge tone={tender.archived_at ? "draft" : statusTone(tender.status)}>{tender.archived_at ? "ARCHIVED" : tender.status.replaceAll("_", " ")}</Badge><span className="min-w-0 break-all text-xs text-[var(--betanor-muted)]">{tender.reference_number}</span></div>
          <button type="button" onClick={(event) => { event.stopPropagation(); setViewTender(tender); }} className="block max-w-full break-words text-left text-base font-semibold text-[var(--betanor-navy)] group-hover:text-[var(--betanor-blue)] focus-visible:underline">{tender.title}</button>
          <p className="break-words text-sm text-[var(--betanor-muted)]">{tender.procuring_organization || "Organization not recorded"}</p>
          <dl className="grid grid-cols-1 gap-x-3 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs min-[420px]:grid-cols-2"><div className="min-w-0"><dt className="text-[var(--betanor-muted)]">Submission deadline</dt><dd className="mt-0.5 break-words font-medium text-[var(--betanor-navy)]">{deadlineLabel(tender.submission_deadline)}</dd></div><div className="min-w-0"><dt className="text-[var(--betanor-muted)]">Decision status</dt><dd className="mt-0.5 break-words font-medium text-[var(--betanor-navy)]">{decisionLabel(tender)}</dd></div></dl>
          <div className="min-w-0">{rowActions(tender)}</div>
        </article>)}</div>
      </> : <p className="px-5 py-12 text-center text-sm text-[var(--betanor-muted)]">{query || statusFilter !== "all" || categoryFilter !== "all" || sourceFilter !== "all" ? "No tenders match these filters." : viewFilter === "submitted" ? "No tenders have been submitted yet." : "No tenders are registered yet."}</p>}

      <nav aria-label="Tender pagination" className="flex flex-col gap-3 border-t border-[var(--betanor-border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <span className="text-xs text-[var(--betanor-muted)]">{totalCount ? `Showing ${firstResult}–${lastResult} of ${totalCount} · Page ${page} of ${pageCount}` : "0 records"}</span>
        <div className="flex gap-2">
          {page > 1 ? <Link href={pageHref(page - 1)} prefetch={false} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Previous</Link> : <span className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs text-[var(--betanor-muted)] opacity-50">Previous</span>}
          {page < pageCount ? <Link href={pageHref(page + 1)} prefetch={false} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Next</Link> : <span className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs text-[var(--betanor-muted)] opacity-50">Next</span>}
        </div>
      </nav>
    </Card>

    {viewTender ? <TenderViewDialog
      tender={viewTender}
      canEdit={canEdit}
      canDelete={canDelete}
      canDecide={canDecide}
      canArchive={canArchive}
      canRestore={canRestore}
      isDeleting={deletingTenderId === viewTender.id}
      isProcessing={processingTenderId === viewTender.id}
      onClose={() => setViewTender(null)}
      onDelete={(tender) => void deleteTender(tender as Tender)}
      onDecision={(tender, decision) => void decideTender(tender as Tender, decision)}
      onArchive={(tender) => void archiveTender(tender as Tender)}
      onRestore={(tender) => void restoreTender(tender as Tender)}
    /> : null}
  </>;
}
