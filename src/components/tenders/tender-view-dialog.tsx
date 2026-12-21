"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { LinkifiedText } from "@/components/ui/linkified-text";

type Attachment = {
  id: string;
  title: string;
  category?: string | null;
  description?: string | null;
  attachment_file_name?: string | null;
  attachment_mime_type?: string | null;
  attachment_size_bytes?: number | null;
  attachment_path?: string | null;
};

type TenderRecord = Record<string, unknown> & { id: string; title: string; reference_number: string; status: string };
type DecisionHistoryItem = { id: string; action: string; reason?: string | null; previous_status: string; new_status: string; actor_name: string; acted_at: string };

function value(tender: TenderRecord, key: string) {
  const value = tender[key];
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function dateValue(raw: unknown, dateOnly = false) {
  if (!raw) return "—";
  const date = new Date(String(raw));
  if (!Number.isFinite(date.getTime())) return String(raw);
  return date.toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa", ...(dateOnly ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" }) });
}

function Section({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return <section className="rounded-xl border border-[var(--betanor-border)] p-4 sm:p-5">
    <h3 className="font-semibold text-[var(--betanor-navy)]">{title}</h3>
    <dl className="mt-4 grid gap-3 sm:grid-cols-2">
      {rows.map(([label, content]) => <div key={label} className="min-w-0">
        <dt className="text-xs font-semibold text-[var(--betanor-muted)]">{label}</dt>
        <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--betanor-text)]"><LinkifiedText text={content || "—"} /></dd>
      </div>)}
    </dl>
  </section>;
}

export function TenderViewDialog({
  tender: initialTender,
  canEdit,
  canDelete,
  canDecide,
  canArchive,
  canRestore,
  isDeleting,
  isProcessing,
  onClose,
  onDelete,
  onDecision,
  onArchive,
  onRestore,
}: {
  tender: TenderRecord;
  canEdit: boolean;
  canDelete: boolean;
  canDecide: boolean;
  canArchive: boolean;
  canRestore: boolean;
  isDeleting: boolean;
  isProcessing: boolean;
  onClose: () => void;
  onDelete: (tender: TenderRecord) => void;
  onDecision: (tender: TenderRecord, decision: "GO" | "NO_GO") => void;
  onArchive: (tender: TenderRecord) => void;
  onRestore: (tender: TenderRecord) => void;
}) {
  const [tender, setTender] = useState(initialTender);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Attachment | null>(null);
  const [decisionHistory, setDecisionHistory] = useState<DecisionHistoryItem[]>([]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/tenders/${initialTender.id}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Tender details could not be loaded.");
        if (!active) return;
        setTender(data.tender as TenderRecord);
        setAttachments((data.requirements ?? []).filter((row: Attachment) => Boolean(row.attachment_path)));
        setDecisionHistory((data.decisionHistory ?? []) as DecisionHistoryItem[]);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Tender details could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialTender.id]);

  const assessment = tender.ai_assessment && typeof tender.ai_assessment === "object" && !Array.isArray(tender.ai_assessment)
    ? tender.ai_assessment as Record<string, unknown>
    : null;
  const sourceSnapshot = tender.source_data && typeof tender.source_data === "object" && !Array.isArray(tender.source_data)
    ? tender.source_data as Record<string, unknown>
    : null;
  const hasScore = typeof tender.ai_compatibility_score === "number" || typeof tender.ai_compatibility_score === "string";
  const isArchived = Boolean(tender.archived_at);
  const sourceUrl = typeof tender.source_url === "string" ? tender.source_url : "";
  const safeSourceUrl = (() => {
    try {
      const parsed = new URL(sourceUrl);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
    } catch {
      return "";
    }
  })();
  const decisionStatus = String(tender.decision_status ?? "PENDING");
  const canMakeDecision = canDecide && !isArchived && decisionStatus === "PENDING" && ["DRAFT", "GO_NO_GO"].includes(tender.status);
  const canManuallyArchive = canArchive && !isArchived && !["SUBMITTED", "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED"].includes(tender.status);
  const decision = decisionStatus === "GO" ? "GO · In progress" : decisionStatus === "NO_GO" ? "NO-GO · Archived" : tender.status === "GO_NO_GO" ? "Decision pending" : tender.status === "DRAFT" ? "Not started" : "Not recorded";

  return <Modal title="Registered tender details" onClose={onClose} className="max-w-5xl">
    <div className="flex flex-col gap-4 border-b border-[var(--betanor-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><Badge tone={isArchived ? "draft" : tender.status === "SUBMITTED" ? "success" : tender.status === "DRAFT" ? "draft" : "info"}>{isArchived ? "ARCHIVED" : tender.status.replaceAll("_", " ")}</Badge><span className="text-xs text-[var(--betanor-muted)]">{tender.reference_number}</span></div>
        <h2 className="mt-2 break-words text-xl font-semibold text-[var(--betanor-navy)]">{tender.title}</h2>
        <p className="mt-1 text-sm text-[var(--betanor-muted)]">{value(tender, "procuring_organization")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && !isArchived && tender.status !== "SUBMITTED" ? <Link href={`/workspace/tenders/${tender.id}?edit=1`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Edit</Link> : null}
        {canMakeDecision ? <><Button type="button" variant="secondary" size="sm" disabled={isProcessing} onClick={() => onDecision(tender, "GO")}>GO</Button><Button type="button" variant="outline" size="sm" disabled={isProcessing} className="border-rose-200 text-rose-800 hover:bg-rose-50" onClick={() => onDecision(tender, "NO_GO")}>NO-GO</Button></> : null}
        {canDelete && !isArchived && tender.status === "DRAFT" && tender.decision_status === "PENDING" ? <Button type="button" variant="danger" size="sm" disabled={isDeleting || isProcessing} onClick={() => onDelete(tender)}>{isDeleting ? "Deleting…" : "Delete draft"}</Button> : null}
        {canManuallyArchive ? <Button type="button" variant="outline" size="sm" disabled={isProcessing} onClick={() => onArchive(tender)}>Archive</Button> : null}
        {isArchived && canRestore ? <Button type="button" variant="secondary" size="sm" disabled={isProcessing} onClick={() => onRestore(tender)}>Restore</Button> : null}
        {!isArchived ? <Link href={`/workspace/tenders/${tender.id}`} className="inline-flex min-h-9 items-center rounded-lg bg-[var(--betanor-navy)] px-3 text-sm font-semibold text-white hover:opacity-90">{canEdit && tender.status === "GO_NO_GO" ? "Continue Go/No-Go" : "Open tender workflow"}</Link> : null}
      </div>
    </div>

    {loading ? <p className="py-8 text-sm text-[var(--betanor-muted)]" role="status">Loading tender information…</p> : error ? <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p> : <div className="mt-4 space-y-3">
      <Section title="General Information" rows={[
        ["Title", value(tender, "title")], ["Reference number", value(tender, "reference_number")],
        ["Procuring organization", value(tender, "procuring_organization")], ["Category", value(tender, "category")],
        ["Tender type", value(tender, "tender_type")], ["Registration source", value(tender, "source_type") === "CRAWLED" ? "Crawler import" : "Manual"],
        ["Source name", value(tender, "source_name")], ["Source record ID", value(tender, "source_record_id")],
        ["Source URL", value(tender, "source_url")], ["Description / scope", value(tender, "description")],
      ]} />
      {safeSourceUrl ? <p className="px-1 text-sm"><a href={safeSourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--betanor-blue)] underline underline-offset-2">Open original tender source ↗</a></p> : null}
      <Section title="Procurement Details" rows={[
        ["Method", value(tender, "procurement_method")], ["Region / delivery location", value(tender, "procurement_region")],
        ["Contract duration", value(tender, "contract_duration")],
      ]} />
      {sourceSnapshot && Object.keys(sourceSnapshot).length ? <section className="rounded-xl border border-[var(--betanor-border)] p-4 sm:p-5"><h3 className="font-semibold text-[var(--betanor-navy)]">Imported source snapshot</h3><p className="mt-1 text-xs text-[var(--betanor-muted)]">Original crawler data retained for reference.</p><pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-[var(--betanor-text)]">{JSON.stringify(sourceSnapshot, null, 2)}</pre></section> : null}
      <Section title="Eligibility Requirements" rows={[["Published criteria", value(tender, "eligibility_requirements")]]} />
      <Section title="Important Dates" rows={[
        ["Issue / publication date", dateValue(tender.issue_date, true)], ["Clarification deadline", dateValue(tender.clarification_deadline)],
        ["Pre-bid meeting", dateValue(tender.pre_bid_meeting_at)], ["Submission deadline", dateValue(tender.submission_deadline)],
        ["Opening date", dateValue(tender.opening_date)],
      ]} />
      <Section title="Financial Requirements" rows={[
        ["Estimated value", tender.estimated_value ? `${value(tender, "currency_code")} ${Number(tender.estimated_value).toLocaleString("en-ET")}` : "—"],
        ["Bid security required", value(tender, "bid_security_required")], ["Bid security amount", tender.bid_security_amount ? `${value(tender, "currency_code")} ${Number(tender.bid_security_amount).toLocaleString("en-ET")}` : "—"],
        ["Performance security required", value(tender, "performance_security_required")], ["Bid validity (days)", value(tender, "bid_validity_days")],
        ["Payment / financial terms", value(tender, "payment_terms")],
      ]} />
      <Section title="Submission Information" rows={[
        ["Submission method", value(tender, "submission_method")], ["Number of copies", value(tender, "submission_copies")],
        ["Submission location / portal", value(tender, "submission_location")], ["Submission contact", value(tender, "submission_contact")],
      ]} />

      <section className="rounded-xl border border-[var(--betanor-border)] p-4 sm:p-5">
        <h3 className="font-semibold text-[var(--betanor-navy)]">AI Assessment & Go/No-Go</h3>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-xs font-semibold text-[var(--betanor-muted)]">AI compatibility score</dt><dd className="mt-1 text-sm">{hasScore ? `${Number(tender.ai_compatibility_score).toFixed(1)}%` : "Not assessed"}</dd></div>
          <div><dt className="text-xs font-semibold text-[var(--betanor-muted)]">Registration status</dt><dd className="mt-1 text-sm">{isArchived ? "ARCHIVED" : tender.status.replaceAll("_", " ")}</dd></div>
          <div><dt className="text-xs font-semibold text-[var(--betanor-muted)]">Go/No-Go decision</dt><dd className="mt-1 text-sm">{decision}</dd></div>
          <div><dt className="text-xs font-semibold text-[var(--betanor-muted)]">Decision date</dt><dd className="mt-1 text-sm">{dateValue(tender.decision_at)}</dd></div>
        </dl>
        {assessment ? <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-[var(--betanor-text)]">{JSON.stringify(assessment, null, 2)}</pre> : <p className="mt-3 text-xs text-[var(--betanor-muted)]">No AI assessment is stored for this tender. The existing workflow status above is shown without alteration.</p>}
        {tender.decision_reason || tender.archive_reason ? <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-[var(--betanor-text)]"><span className="font-semibold">Decision / archive reason:</span> {String(tender.decision_reason || tender.archive_reason)}</p> : null}
        {decisionHistory.length ? <div className="mt-4 border-t border-[var(--betanor-border)] pt-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">Decision history</h4><ol className="mt-2 space-y-2">{decisionHistory.map((item) => <li key={item.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-[var(--betanor-text)]"><span className="font-semibold">{item.action.replaceAll("_", " ")}</span><span> · {item.actor_name} · {dateValue(item.acted_at)}</span>{item.reason ? <p className="mt-1 whitespace-pre-wrap break-words">{item.reason}</p> : null}</li>)}</ol></div> : null}
      </section>

      <section className="rounded-xl border border-[var(--betanor-border)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[var(--betanor-navy)]">Attachments</h3><span className="text-xs text-[var(--betanor-muted)]">{attachments.length} file{attachments.length === 1 ? "" : "s"}</span></div>
        {attachments.length ? <div className="mt-3 divide-y divide-[var(--betanor-border)]">{attachments.map((attachment) => {
          const previewable = attachment.attachment_mime_type === "application/pdf" || attachment.attachment_mime_type?.startsWith("image/") || attachment.attachment_mime_type === "text/plain";
          const baseUrl = `/api/tenders/${tender.id}/requirements/${attachment.id}/attachment`;
          return <div key={attachment.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><p className="break-words text-sm font-medium text-[var(--betanor-navy)]">{attachment.attachment_file_name}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{attachment.category || "Other"}{attachment.attachment_size_bytes ? ` · ${(attachment.attachment_size_bytes / 1024 / 1024).toFixed(1)} MB` : ""}</p></div>
            <div className="flex shrink-0 flex-wrap gap-2">{previewable ? <Button type="button" size="sm" variant="outline" onClick={() => setPreview((current) => current?.id === attachment.id ? null : attachment)}>{preview?.id === attachment.id ? "Close preview" : "Preview"}</Button> : null}<a href={`${baseUrl}?download=1`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">Download</a></div>
            {preview?.id === attachment.id ? <div className="w-full basis-full overflow-hidden rounded-lg border border-[var(--betanor-border)] bg-slate-50">{attachment.attachment_mime_type?.startsWith("image/") ? <Image unoptimized width={1400} height={1000} src={baseUrl} alt={attachment.attachment_file_name || "Tender attachment preview"} className="mx-auto max-h-[55vh] max-w-full object-contain" /> : <iframe title={`Preview ${attachment.attachment_file_name}`} src={baseUrl} className="h-[55vh] w-full" />}</div> : null}
          </div>;
        })}</div> : <p className="mt-2 text-sm text-[var(--betanor-muted)]">No tender registration files are attached.</p>}
      </section>
    </div>}
  </Modal>;
}
