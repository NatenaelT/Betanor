"use client";

import { useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { MAX_PRIVATE_UPLOAD_BYTES, uploadPrivateFileResumable } from "@/lib/supabase/resumable-upload";
import { tenderCategories, tenderStatuses } from "@/lib/tender-registration";

const procurementMethods = ["Open tender", "National competitive bidding", "International competitive bidding", "Request for quotation", "Request for proposal", "Framework agreement", "Direct procurement", "Other"] as const;
const submissionMethods = ["Electronic portal", "Physical submission", "Email", "Portal and physical", "Other"] as const;

type TenderValues = Record<string, unknown>;
type TenderRecord = Record<string, unknown> & { id: string };

function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function localDateTime(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return text(value).slice(0, 16);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Addis_Ababa",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function toEthiopiaISOString(value: string) {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return new Date(`${value}:00+03:00`).toISOString();
  }
  return new Date(value).toISOString();
}

function getAlias(row: Record<string, unknown>, aliases: string[]) {
  for (const alias of aliases) {
    const value = row[alias];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  }
  return undefined;
}

function importValues(source: unknown): TenderValues {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Error("Crawler data must be a JSON object.");
  const outer = source as Record<string, unknown>;
  const row = (outer.tender && typeof outer.tender === "object" ? outer.tender : outer.record && typeof outer.record === "object" ? outer.record : outer) as Record<string, unknown>;
  const aliases: Record<string, string[]> = {
    title: ["title", "tender_title", "tenderTitle", "name"],
    reference_number: ["reference_number", "referenceNumber", "tender_reference", "tenderReference", "reference", "ref"],
    procuring_organization: ["procuring_organization", "procuringOrganization", "organization", "procuring_entity", "procuringEntity", "buyer"],
    description: ["description", "scope", "summary"],
    tender_type: ["tender_type", "tenderType", "type"],
    category: ["category", "procurement_category", "procurementCategory"],
    procurement_method: ["procurement_method", "procurementMethod", "method"],
    procurement_region: ["procurement_region", "procurementRegion", "region", "location"],
    contract_duration: ["contract_duration", "contractDuration", "duration"],
    eligibility_requirements: ["eligibility_requirements", "eligibilityRequirements", "eligibility"],
    issue_date: ["issue_date", "issueDate", "published_at", "publishedAt"],
    clarification_deadline: ["clarification_deadline", "clarificationDeadline"],
    pre_bid_meeting_at: ["pre_bid_meeting_at", "preBidMeetingAt", "pre_bid_meeting", "preBidMeeting"],
    submission_deadline: ["submission_deadline", "submissionDeadline", "deadline", "closing_date", "closingDate"],
    opening_date: ["opening_date", "openingDate"],
    currency_code: ["currency_code", "currencyCode", "currency"],
    estimated_value: ["estimated_value", "estimatedValue", "budget", "value"],
    bid_security_required: ["bid_security_required", "bidSecurityRequired"],
    bid_security_amount: ["bid_security_amount", "bidSecurityAmount", "bid_security", "bidSecurity"],
    performance_security_required: ["performance_security_required", "performanceSecurityRequired"],
    bid_validity_days: ["bid_validity_days", "bidValidityDays"],
    payment_terms: ["payment_terms", "paymentTerms"],
    submission_method: ["submission_method", "submissionMethod"],
    submission_location: ["submission_location", "submissionLocation", "submission_address", "submissionAddress"],
    submission_contact: ["submission_contact", "submissionContact", "contact_email", "contactEmail"],
    submission_copies: ["submission_copies", "submissionCopies", "copies"],
    source_name: ["source_name", "sourceName", "source", "publisher"],
    source_url: ["source_url", "sourceUrl", "url", "link"],
    source_record_id: ["source_record_id", "sourceRecordId", "crawl_id", "crawlId", "id"],
  };
  const mapped: TenderValues = { source_type: "CRAWLED" };
  for (const [key, names] of Object.entries(aliases)) {
    const value = getAlias(row, names);
    if (value === undefined) continue;
    if (["clarification_deadline", "pre_bid_meeting_at", "submission_deadline", "opening_date"].includes(key)) {
      mapped[key] = localDateTime(value);
    } else if (key === "issue_date") {
      mapped[key] = text(value).slice(0, 10);
    } else {
      mapped[key] = text(value);
    }
  }
  return mapped;
}

function Section({ title, hint, children, open = false }: { title: string; hint?: string; children: React.ReactNode; open?: boolean }) {
  return <details open={open} className="rounded-xl border border-[var(--betanor-border)] bg-white">
    <summary className="cursor-pointer list-none px-4 py-3.5 sm:px-5">
      <span className="font-semibold text-[var(--betanor-navy)]">{title}</span>
      {hint ? <span className="mt-1 block text-xs text-[var(--betanor-muted)]">{hint}</span> : null}
    </summary>
    <div className="grid gap-4 border-t border-[var(--betanor-border)] p-4 sm:grid-cols-2 sm:p-5">{children}</div>
  </details>;
}

export function TenderRegistrationForm({
  mode,
  tender,
  departments = [],
  onCancel,
  onSaved,
}: {
  mode: "create" | "edit";
  tender?: TenderRecord;
  departments?: Array<{ id: string; name: string }>;
  onCancel: () => void;
  onSaved: (tender: TenderRecord, intent: "DRAFT" | "REGISTER") => void;
}) {
  const [seed, setSeed] = useState<TenderValues>(tender ?? {});
  const [formKey, setFormKey] = useState(0);
  const [sourceType, setSourceType] = useState(() => text(tender?.source_type) || "MANUAL");
  const [crawlerJson, setCrawlerJson] = useState("");
  const [sourceDataJson, setSourceDataJson] = useState(() => {
    const value = tender?.source_data;
    return value && typeof value === "object" ? JSON.stringify(value, null, 2) : "{}";
  });
  const [message, setMessage] = useState("");
  const [existingTenderId, setExistingTenderId] = useState("");
  const [saving, setSaving] = useState(false);

  function defaultValue(key: string, fallback = "") {
    const value = seed[key];
    if (["clarification_deadline", "pre_bid_meeting_at", "submission_deadline", "opening_date"].includes(key)) return localDateTime(value) || fallback;
    if (key === "bid_security_required" || key === "performance_security_required") return value === true ? "true" : value === false ? "false" : fallback;
    return text(value) || fallback;
  }

  function applyCrawlerData() {
    try {
      const parsed: unknown = JSON.parse(crawlerJson);
      const values = importValues(parsed);
      setSeed((current) => ({ ...current, ...values }));
      setSourceType("CRAWLED");
      setSourceDataJson(JSON.stringify(parsed));
      setFormKey((key) => key + 1);
      setMessage("Crawler fields populated. Review and complete them before saving.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read crawler data.");
    }
  }

  async function uploadAttachments(tenderId: string, files: File[]) {
    for (const file of files) {
      if (file.size > MAX_PRIVATE_UPLOAD_BYTES) throw new Error(`${file.name} is larger than the 50 MB file limit.`);
      const requirementResponse = await fetch(`/api/tenders/${tenderId}/requirements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: `Tender document: ${file.name}`, category: "Other", description: "Optional tender registration attachment.", isMandatory: false }),
      });
      const requirementData = await requirementResponse.json().catch(() => ({}));
      if (!requirementResponse.ok || !requirementData.requirement?.id) throw new Error(requirementData.error || `Could not attach ${file.name}.`);
      const requirementId = String(requirementData.requirement.id);
      const safeName = file.name.replace(/[^a-z0-9._-]/gi, "_").slice(0, 160) || "attachment";
      const storagePath = `${tenderId}/${requirementId}/${crypto.randomUUID()}-${safeName}`;
      try {
        await uploadPrivateFileResumable("betanor-tender-checklists", storagePath, file, (percentage) => {
          setMessage(`Uploading ${file.name} securely… ${percentage}%`);
        });
        const uploadResponse = await fetch(`/api/tenders/${tenderId}/requirements/${requirementId}/attachment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storagePath, fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
        });
        const uploadData = await uploadResponse.json().catch(() => ({}));
        if (!uploadResponse.ok) throw new Error(uploadData.error || `Could not upload ${file.name}.`);
      } catch (error) {
        try {
          await createClient().storage.from("betanor-tender-checklists").remove([storagePath]);
          await fetch(`/api/tenders/${tenderId}/requirements?requirementId=${encodeURIComponent(requirementId)}`, { method: "DELETE" });
        } catch { /* Preserve the original upload error for the form. */ }
        throw error;
      }
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value === "REGISTER" ? "REGISTER" : "DRAFT";
    const files = formData.getAll("attachments").filter((item): item is File => item instanceof File && item.size > 0);
    const body: Record<string, unknown> = {};
    for (const [key, value] of formData.entries()) {
      if (key === "attachments" || key === "source_data") continue;
      body[key] = typeof value === "string" ? value.trim() : "";
    }
    try {
      body.source_data = JSON.parse(sourceDataJson || "{}");
    } catch {
      setMessage("The imported crawler snapshot is not valid JSON.");
      return;
    }
    for (const field of ["clarification_deadline", "pre_bid_meeting_at", "submission_deadline", "opening_date"]) {
      const value = body[field];
      if (typeof value === "string" && value) body[field] = toEthiopiaISOString(value);
    }
    if (mode === "create") body.status = intent === "REGISTER" ? "GO_NO_GO" : "DRAFT";

    setSaving(true);
    setMessage("");
    setExistingTenderId("");
    try {
      const response = await fetch(mode === "create" ? "/api/tenders" : `/api/tenders/${tender?.id}`, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.tender) {
        if (response.status === 409 && typeof data.existingTenderId === "string") setExistingTenderId(data.existingTenderId);
        throw new Error(data.error || "Tender could not be saved.");
      }
      const savedTender = data.tender as TenderRecord;
      try {
        await uploadAttachments(savedTender.id, files);
      } catch (error) {
        setMessage(`Tender saved, but an attachment could not be added: ${error instanceof Error ? error.message : "upload failed"}`);
        onSaved(savedTender, intent);
        return;
      }
      setMessage(mode === "edit" ? "Tender details saved." : intent === "REGISTER" ? "Tender registered and ready for the existing Go/No-Go workflow." : "Draft saved.");
      onSaved(savedTender, intent);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tender could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <form key={formKey} onSubmit={(event) => void save(event)} className="space-y-3">
    <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs leading-5 text-[var(--betanor-blue)]">Fields marked <span className="font-bold text-rose-600">*</span> are required. Other fields are optional. Crawler imports must include their original source URL.</p>
    {mode === "create" ? <details className="rounded-xl border border-dashed border-[var(--betanor-border)] bg-slate-50/70">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--betanor-blue)]">Import crawled tender data</summary>
      <div className="space-y-3 border-t border-[var(--betanor-border)] p-4">
        <p className="text-xs leading-5 text-[var(--betanor-muted)]">Paste a crawler JSON record to prefill matching fields. The current portal has no connected crawler feed; you can still register manually. Imported fields remain editable.</p>
        <textarea aria-label="Crawler tender JSON" rows={5} value={crawlerJson} onChange={(event) => setCrawlerJson(event.target.value)} className="w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 py-2 font-mono text-xs" placeholder='{"title":"...","reference_number":"...","submission_deadline":"..."}' />
        <Button type="button" size="sm" variant="outline" onClick={applyCrawlerData}>Prefill from JSON</Button>
      </div>
    </details> : null}
    <input type="hidden" name="source_data" value={sourceDataJson} readOnly />

    <Section title="General Information" hint="The tender title is required. Internal reference is generated when omitted." open>
      <div><FieldLabel required htmlFor="tender-title">Tender title</FieldLabel><Input id="tender-title" name="title" required minLength={3} maxLength={300} defaultValue={defaultValue("title")} /></div>
      <div><FieldLabel required={mode === "edit"} htmlFor="tender-reference">Tender reference number {mode === "create" ? "(optional)" : ""}</FieldLabel><Input id="tender-reference" name="reference_number" required={mode === "edit"} maxLength={120} defaultValue={defaultValue("reference_number")} placeholder={mode === "create" ? "Generated if not available" : undefined} /></div>
      <div><FieldLabel htmlFor="tender-org">Procuring organization</FieldLabel><Input id="tender-org" name="procuring_organization" maxLength={240} defaultValue={defaultValue("procuring_organization")} /></div>
      <div><FieldLabel htmlFor="tender-category">Category</FieldLabel><select id="tender-category" name="category" defaultValue={defaultValue("category", "Other")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{tenderCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></div>
      <div><FieldLabel htmlFor="tender-type">Tender type</FieldLabel><Input id="tender-type" name="tender_type" maxLength={120} defaultValue={defaultValue("tender_type")} placeholder="Open tender, RFQ, framework…" /></div>
      {mode === "create" ? <div><FieldLabel required htmlFor="tender-source">Registration source</FieldLabel><select id="tender-source" name="source_type" required value={sourceType} onChange={(event) => setSourceType(event.target.value)} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="MANUAL">Manual registration</option><option value="CRAWLED">Crawler import</option></select></div> : <input type="hidden" name="source_type" value={defaultValue("source_type", "MANUAL")} />}
      <div className="sm:col-span-2"><FieldLabel htmlFor="tender-description">Description / scope</FieldLabel><textarea id="tender-description" name="description" rows={3} maxLength={10000} defaultValue={defaultValue("description")} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" /></div>
      {mode === "create" ? <>
        <div><FieldLabel htmlFor="tender-source-name">Source name</FieldLabel><Input id="tender-source-name" name="source_name" maxLength={160} defaultValue={defaultValue("source_name")} placeholder="e.g. procurement portal" /></div>
        <div><FieldLabel htmlFor="tender-source-id">Crawler record ID</FieldLabel><Input id="tender-source-id" name="source_record_id" maxLength={200} defaultValue={defaultValue("source_record_id")} /></div>
        <div className="sm:col-span-2"><FieldLabel required={sourceType === "CRAWLED"} htmlFor="tender-source-url">Original tender source URL {sourceType === "MANUAL" ? "(optional)" : ""}</FieldLabel><Input id="tender-source-url" name="source_url" type="url" required={sourceType === "CRAWLED"} maxLength={1000} defaultValue={defaultValue("source_url")} placeholder="https://…" /></div>
      </> : <>
        <div><FieldLabel htmlFor="tender-source-name-edit">Source name (optional)</FieldLabel><Input id="tender-source-name-edit" name="source_name" maxLength={160} defaultValue={defaultValue("source_name")} /></div>
        <div><FieldLabel htmlFor="tender-source-id-edit">Crawler record ID (optional)</FieldLabel><Input id="tender-source-id-edit" name="source_record_id" maxLength={200} defaultValue={defaultValue("source_record_id")} /></div>
        <div className="sm:col-span-2"><FieldLabel required={sourceType === "CRAWLED"} htmlFor="tender-source-url-edit">Original tender source URL {sourceType === "MANUAL" ? "(optional)" : ""}</FieldLabel><Input id="tender-source-url-edit" name="source_url" type="url" required={sourceType === "CRAWLED"} maxLength={1000} defaultValue={defaultValue("source_url")} placeholder="https://…" /></div>
      </>}
    </Section>

    <Section title="Procurement Details" hint="Method, region, and contract context.">
      <div><FieldLabel htmlFor="procurement-method">Procurement method</FieldLabel><select id="procurement-method" name="procurement_method" defaultValue={defaultValue("procurement_method")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Select method</option>{procurementMethods.map((method) => <option key={method}>{method}</option>)}</select></div>
      <div><FieldLabel htmlFor="procurement-region">Region / delivery location</FieldLabel><Input id="procurement-region" name="procurement_region" maxLength={200} defaultValue={defaultValue("procurement_region")} /></div>
      <div className="sm:col-span-2"><FieldLabel htmlFor="contract-duration">Expected contract duration</FieldLabel><Input id="contract-duration" name="contract_duration" maxLength={160} defaultValue={defaultValue("contract_duration")} placeholder="e.g. 12 months" /></div>
      {mode === "edit" && departments.length ? <div><FieldLabel htmlFor="tender-department">Department</FieldLabel><select id="tender-department" name="department_id" defaultValue={defaultValue("department_id")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></div> : mode === "edit" ? <input type="hidden" name="department_id" value={defaultValue("department_id")} /> : null}
      {mode === "create" && departments.length ? <div><FieldLabel htmlFor="tender-department">Department</FieldLabel><select id="tender-department" name="department_id" defaultValue={defaultValue("department_id")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></div> : null}
    </Section>

    <Section title="Eligibility Requirements" hint="Record the published eligibility criteria; these can be completed later.">
      <div className="sm:col-span-2"><FieldLabel htmlFor="eligibility">Eligibility and required credentials</FieldLabel><textarea id="eligibility" name="eligibility_requirements" rows={4} maxLength={10000} defaultValue={defaultValue("eligibility_requirements")} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" placeholder="Licences, registrations, experience, or other stated requirements" /></div>
    </Section>

    <Section title="Important Dates" hint="All dates are optional until confirmed by the source notice.">
      <div><FieldLabel htmlFor="issue-date">Issue / publication date</FieldLabel><Input id="issue-date" name="issue_date" type="date" defaultValue={defaultValue("issue_date")} /></div>
      <div><FieldLabel htmlFor="clarification-deadline">Clarification deadline</FieldLabel><Input id="clarification-deadline" name="clarification_deadline" type="datetime-local" defaultValue={defaultValue("clarification_deadline")} /></div>
      <div><FieldLabel htmlFor="prebid-date">Pre-bid meeting</FieldLabel><Input id="prebid-date" name="pre_bid_meeting_at" type="datetime-local" defaultValue={defaultValue("pre_bid_meeting_at")} /></div>
      <div><FieldLabel htmlFor="submission-deadline">Submission deadline</FieldLabel><Input id="submission-deadline" name="submission_deadline" type="datetime-local" defaultValue={defaultValue("submission_deadline")} /></div>
      <div><FieldLabel htmlFor="opening-date">Opening date</FieldLabel><Input id="opening-date" name="opening_date" type="datetime-local" defaultValue={defaultValue("opening_date")} /></div>
    </Section>

    <Section title="Financial Requirements" hint="CPO, bid security, and performance guarantee remain optional unless the notice requires them.">
      <div><FieldLabel htmlFor="estimated-value">Estimated value</FieldLabel><Input id="estimated-value" name="estimated_value" type="number" min="0" step="0.01" defaultValue={defaultValue("estimated_value")} /></div>
      <div><FieldLabel htmlFor="currency-code">Currency</FieldLabel><select id="currency-code" name="currency_code" defaultValue={defaultValue("currency_code", "ETB")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="ETB">ETB · Ethiopian birr</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="GBP">GBP</option></select></div>
      <div><FieldLabel htmlFor="bid-security-required">Bid security required?</FieldLabel><select id="bid-security-required" name="bid_security_required" defaultValue={defaultValue("bid_security_required")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Not specified</option><option value="true">Yes</option><option value="false">No</option></select></div>
      <div><FieldLabel htmlFor="bid-security-amount">Bid security amount</FieldLabel><Input id="bid-security-amount" name="bid_security_amount" type="number" min="0" step="0.01" defaultValue={defaultValue("bid_security_amount")} /></div>
      <div><FieldLabel htmlFor="performance-security-required">Performance security required?</FieldLabel><select id="performance-security-required" name="performance_security_required" defaultValue={defaultValue("performance_security_required")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Not specified</option><option value="true">Yes</option><option value="false">No</option></select></div>
      <div><FieldLabel htmlFor="bid-validity-days">Bid validity (days)</FieldLabel><Input id="bid-validity-days" name="bid_validity_days" type="number" min="1" step="1" defaultValue={defaultValue("bid_validity_days")} /></div>
      <div className="sm:col-span-2"><FieldLabel htmlFor="payment-terms">Payment / financial terms</FieldLabel><textarea id="payment-terms" name="payment_terms" rows={2} maxLength={2000} defaultValue={defaultValue("payment_terms")} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" /></div>
    </Section>

    <Section title="Submission Information" hint="How and where the proposal must be submitted.">
      <div><FieldLabel htmlFor="submission-method">Submission method</FieldLabel><select id="submission-method" name="submission_method" defaultValue={defaultValue("submission_method")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Select method</option>{submissionMethods.map((method) => <option key={method}>{method}</option>)}</select></div>
      <div><FieldLabel htmlFor="submission-copies">Number of copies</FieldLabel><Input id="submission-copies" name="submission_copies" type="number" min="1" step="1" defaultValue={defaultValue("submission_copies")} /></div>
      <div className="sm:col-span-2"><FieldLabel htmlFor="submission-location">Submission location / portal</FieldLabel><Input id="submission-location" name="submission_location" maxLength={500} defaultValue={defaultValue("submission_location")} /></div>
      <div className="sm:col-span-2"><FieldLabel htmlFor="submission-contact">Submission contact</FieldLabel><Input id="submission-contact" name="submission_contact" maxLength={240} defaultValue={defaultValue("submission_contact")} /></div>
    </Section>

    {mode === "edit" ? <Section title="Workflow State" hint="This uses the existing tender workflow; submitted tenders remain immutable.">
      <div><FieldLabel htmlFor="tender-workflow-status">Current status</FieldLabel><select id="tender-workflow-status" name="status" defaultValue={defaultValue("status", "DRAFT")} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{tenderStatuses.filter(([value]) => value !== "SUBMITTED").map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    </Section> : null}

    <Section title="Attachments" hint="Optional private checklist files. PDF and image files can be previewed; supported office files are downloadable.">
      <div className="sm:col-span-2"><FieldLabel htmlFor="tender-attachments">Upload tender documents</FieldLabel><Input id="tender-attachments" name="attachments" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt" /><p className="mt-1 text-xs text-[var(--betanor-muted)]">Private, resumable uploads up to 50 MB per file. Add files only when you have permission to share them internally.</p></div>
    </Section>

    {message ? <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900" role="status">{message}{existingTenderId ? <> <Link className="font-semibold underline" href={`/workspace/tenders/${existingTenderId}`}>View the existing tender</Link></> : null}</p> : null}
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--betanor-border)] bg-white py-3">
      <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
      {mode === "create" ? <>
        <Button type="submit" name="intent" value="DRAFT" variant="outline" disabled={saving}>{saving ? "Saving…" : "Save Draft"}</Button>
        <Button type="submit" name="intent" value="REGISTER" disabled={saving}>{saving ? "Registering…" : "Register tender"}</Button>
      </> : <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>}
    </div>
  </form>;
}
