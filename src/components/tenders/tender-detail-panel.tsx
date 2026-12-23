"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { TenderGuaranteesSection } from "@/components/tenders/tender-guarantees-section";
import { TenderOfferEditor, type TenderOffer } from "@/components/tenders/tender-offer-editor";
import { TenderRegistrationForm } from "@/components/tenders/tender-registration-form";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { createClient } from "@/lib/supabase/client";
import { MAX_PRIVATE_UPLOAD_BYTES, uploadPrivateFileResumable } from "@/lib/supabase/resumable-upload";

const checklistCategories = [
  "Technical",
  "Financial",
  "Licences & Registrations",
  "Legal",
  "Administrative",
  "Security & Guarantees",
  "Submission",
  "Other",
] as const;

type Requirement = {
  id: string;
  title: string;
  description?: string | null;
  category?: string | null;
  is_mandatory: boolean;
  is_complete: boolean;
  attachment_path?: string | null;
  attachment_file_name?: string | null;
  attachment_mime_type?: string | null;
  attachment_size_bytes?: number | null;
  assignee_id?: string | null;
  due_at?: string | null;
  review_status?: string | null;
  review_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};
type Guarantee = { id: string; guarantee_type: string; reference_number: string; financial_institution: string | null; amount: number; currency_code: string; issue_date: string | null; expiry_date: string | null; beneficiary: string | null; purpose: string | null; status: string; release_return_date: string | null; notes: string | null };
type TenderDetail = { id: string; title: string; reference_number: string; procuring_organization?: string | null; description?: string | null; tender_type?: string | null; status: string; decision_status?: string | null; submission_deadline?: string | null; estimated_value?: number | null; currency_code?: string | null; issue_date?: string | null; department_id?: string | null; [key: string]: unknown };
type TenderDepartment = { id: string; name: string };
type StaffOption = { id: string; full_name: string };
type TaskSummary = { id: string; task_code?: string | null; title: string; status: string; due_on?: string | null };
type LinkedTask = TaskSummary & { task_type: string };
type TenderActivity = { id: string; activity_type: string; body?: string | null; actor_id?: string | null; created_at: string };
type LinkedEmail = { id: string; subject: string; status: string; sent_at?: string | null; created_at: string };
type FinalSubmission = { id: string; submission_date: string; submission_time: string; submission_method?: string | null; portal_or_location?: string | null; confirmation_number?: string | null; technical_proposal_version?: string | null; financial_proposal_version?: string | null; guarantee_reference?: string | null; email_message_id?: string | null; content_hash: string; snapshot?: Record<string, unknown> };
const workspaceTabs = [
  ["overview", "Overview"], ["requirements", "Requirements & Checklist"], ["technical", "Technical Offer"],
  ["financial", "Financial Offer"], ["documents", "Supporting Documents"], ["guarantees", "CPO & Bank Guarantee"],
  ["tasks", "Tasks & Assignments"], ["review", "Review & Approval"], ["submission", "Submission"], ["history", "Communication & History"],
] as const;

function localDateTimeValue(raw?: string | null) {
  if (!raw) return "";
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function TenderDetailPanel({
  tender,
  requirements,
  guarantees,
  departments,
  offers,
  offerVersions,
  availableTasks,
  linkedTasks: initialLinkedTasks,
  activities: initialActivities,
  linkedEmails,
  finalSubmission,
  staffOptions,
  companyName,
  canEdit,
  canDelete,
  canGuarantee,
  canSubmit,
  canReviewOffers,
  canViewFinancialOffer,
  canAssignTasks,
  openEditInitially,
}: {
  tender: TenderDetail;
  requirements: Requirement[];
  guarantees: Guarantee[];
  departments: TenderDepartment[];
  offers: TenderOffer[];
  offerVersions: Array<{ id: string; offer_id: string; version: number; title: string; status: string; created_at: string }>;
  availableTasks: TaskSummary[];
  linkedTasks: LinkedTask[];
  activities: TenderActivity[];
  linkedEmails: LinkedEmail[];
  finalSubmission: FinalSubmission | null;
  staffOptions: StaffOption[];
  companyName: string;
  canEdit: boolean;
  canDelete: boolean;
  canGuarantee: boolean;
  canSubmit: boolean;
  canReviewOffers: boolean;
  canViewFinancialOffer: boolean;
  canAssignTasks: boolean;
  openEditInitially: boolean;
}) {
  const router = useRouter();
  const { confirm, prompt } = useAppDialog();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(openEditInitially);
  const [checks, setChecks] = useState(requirements);
  const [tab, setTab] = useState<(typeof workspaceTabs)[number][0]>("overview");
  const [clock, setClock] = useState(0);
  const [linkedTasks, setLinkedTasks] = useState(initialLinkedTasks);
  const [activities, setActivities] = useState(initialActivities);
  const [taskId, setTaskId] = useState("");
  const [taskType, setTaskType] = useState("PROPOSAL");
  const [activityNote, setActivityNote] = useState("");
  const [submissionMethod, setSubmissionMethod] = useState("Physical delivery");
  const [submissionPlace, setSubmissionPlace] = useState("");
  const [confirmationNumber, setConfirmationNumber] = useState("");
  const [selectedDocuments, setSelectedDocuments] = useState<string[]>(requirements.filter((item) => item.attachment_path && item.review_status === "APPROVED").map((item) => item.id));
  useEffect(() => { const start = window.setTimeout(() => setClock(Date.now()), 0); const timer = window.setInterval(() => setClock(Date.now()), 60_000); return () => { window.clearTimeout(start); window.clearInterval(timer); }; }, []);
  const groups = useMemo(() => {
    const grouped = new Map<string, Requirement[]>();
    for (const item of checks) {
      const category = item.category || "Other";
      grouped.set(category, [...(grouped.get(category) ?? []), item]);
    }
    return [...grouped.entries()];
  }, [checks]);
  const locked = tender.status === "SUBMITTED";

  async function request(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(path, {
        method,
        headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" },
        body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(data.error || "Could not save the change.");
        return null;
      }
      return data;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not connect. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function post(path: string, body: unknown) {
    const result = await request(path, "POST", body);
    if (result) {
      setMessage("Saved.");
      window.location.reload();
    }
  }

  async function deleteTender() {
    const approved = await confirm({ title: "Delete draft tender?", description: `Delete “${tender.reference_number} · ${tender.title}”? Only draft tenders can be deleted. Other statuses remain in history. Remove checklist attachments first.`, confirmLabel: "Delete tender", destructive: true });
    if (!approved) return;
    const result = await request(`/api/tenders/${tender.id}`, "DELETE");
    if (result) router.push("/workspace/tenders?deleted=1");
  }

  async function submit() {
    if (checks.some((item) => item.is_mandatory && !item.is_complete)) {
      setMessage("Complete every mandatory checklist item first.");
      return;
    }
    if (submissionMethod === "Email") {
      setMessage("Compose and send the approved tender package from the linked Betanor mailbox first. Then return here to record the email submission.");
      return;
    }
    if (offers.some((offer) => offer.status !== "APPROVED")) {
      setMessage("Get approval for every saved technical or financial offer before final submission.");
      return;
    }
    const approved = await confirm({ title: "Finalize tender submission?", description: `Record this tender as submitted by ${submissionMethod.toLowerCase()}? The selected package and final tender state will be preserved.`, confirmLabel: "Record submission" });
    if (!approved) return;
    const result = await request(`/api/tenders/${tender.id}/submission`, "POST", { method: submissionMethod, place: submissionPlace, confirmationNumber, documentIds: selectedDocuments });
    if (result) router.push("/workspace/tenders?view=submitted");
  }

  async function linkTask() {
    if (!taskId) return;
    const result = await request(`/api/tenders/${tender.id}/tasks`, "POST", { taskId, taskType });
    if (result) {
      const task = availableTasks.find((item) => item.id === taskId);
      if (task && !linkedTasks.some((item) => item.id === task.id)) setLinkedTasks((current) => [{ ...task, task_type: taskType }, ...current]);
      setTaskId("");
      setActivities((current) => [{ id: `new-${Date.now()}`, activity_type: "TASK_LINKED", body: "A task was linked to tender preparation.", created_at: new Date().toISOString() }, ...current]);
    }
  }

  async function unlinkTask(task: LinkedTask) {
    const result = await request(`/api/tenders/${tender.id}/tasks?taskId=${task.id}`, "DELETE");
    if (result) setLinkedTasks((current) => current.filter((item) => item.id !== task.id));
  }

  async function addActivity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await request(`/api/tenders/${tender.id}/activities`, "POST", { body: activityNote });
    if (result) {
      setActivities((current) => [result.activity, ...current]);
      setActivityNote("");
    }
  }

  const offerMap = new Map(offers.map((offer) => [offer.offer_type, offer]));
  const workflowStarted = tender.decision_status === "GO" || !["DRAFT", "GO_NO_GO"].includes(tender.status);
  const deadlineDate = tender.submission_deadline ? new Date(tender.submission_deadline).getTime() : null;
  const secondsLeft = deadlineDate === null ? null : Math.floor((deadlineDate - clock) / 1000);
  const countdown = secondsLeft === null ? "Deadline not set" : secondsLeft <= 0 ? "Deadline passed" : `${Math.floor(secondsLeft / 86400)}d ${Math.floor((secondsLeft % 86400) / 3600)}h ${Math.floor((secondsLeft % 3600) / 60)}m remaining`;

  async function updateComplete(item: Requirement) {
    const next = !item.is_complete;
    const result = await request(`/api/tenders/${tender.id}/requirements`, "PATCH", { id: item.id, isComplete: next });
    if (result) setChecks((current) => current.map((row) => row.id === item.id ? result.requirement : row));
  }

  async function reviewRequirement(item: Requirement, action: "request" | "approve" | "changes") {
    let reviewNote: string | null = null;
    if (action === "changes") {
      reviewNote = await prompt({
        title: "Request checklist changes",
        description: `Explain what needs to change for “${item.title}”.`,
        inputLabel: "Review note",
        placeholder: "Describe the required correction",
        submitLabel: "Send changes",
        validate: (value) => value.length < 3 ? "Enter at least 3 characters." : null,
      });
      if (reviewNote === null) return;
    }
    const result = await request(`/api/tenders/${tender.id}/requirements`, "PATCH", { id: item.id, reviewAction: action, reviewNote });
    if (!result) return;
    const updated = result.requirement as Requirement;
    setChecks((current) => current.map((row) => row.id === item.id ? updated : row));
    if (updated.review_status === "APPROVED" && updated.attachment_path) {
      setSelectedDocuments((current) => current.includes(updated.id) ? current : [...current, updated.id]);
    } else {
      setSelectedDocuments((current) => current.filter((id) => id !== updated.id));
    }
  }

  async function saveItem(event: React.FormEvent<HTMLFormElement>, item: Requirement) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await request(`/api/tenders/${tender.id}/requirements`, "PATCH", {
      id: item.id,
      title: String(form.get("title") ?? ""),
      category: String(form.get("category") ?? "Other"),
      description: String(form.get("description") ?? ""),
      isMandatory: form.get("isMandatory") === "on",
      assigneeId: String(form.get("assigneeId") ?? ""),
      dueAt: String(form.get("dueAt") ?? ""),
    });
    if (result) setChecks((current) => current.map((row) => row.id === item.id ? result.requirement : row));
  }

  async function uploadAttachment(event: React.FormEvent<HTMLFormElement>, item: Requirement) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) {
      setMessage("Choose a file first. Uploads are optional.");
      return;
    }
    if (file.size > MAX_PRIVATE_UPLOAD_BYTES) {
      setMessage("Checklist files may be up to 50 MB each.");
      return;
    }
    const safeName = file.name.replace(/[^a-z0-9._-]/gi, "_").slice(0, 160) || "attachment";
    const storagePath = `${tender.id}/${item.id}/${crypto.randomUUID()}-${safeName}`;
    setBusy(true);
    setMessage("Starting secure resumable upload…");
    try {
      await uploadPrivateFileResumable("betanor-tender-checklists", storagePath, file, (percentage) => {
        setMessage(`Uploading file securely… ${percentage}%`);
      });
      const response = await fetch(`/api/tenders/${tender.id}/requirements/${item.id}/attachment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath, fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The uploaded file could not be attached to this checklist item.");
      setMessage("Checklist file uploaded.");
      window.location.reload();
    } catch (error) {
      try {
        await createClient().storage.from("betanor-tender-checklists").remove([storagePath]);
      } catch { /* Keep the upload error visible if cleanup cannot complete. */ }
      setMessage(error instanceof Error ? error.message : "Checklist file upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem(item: Requirement) {
    const approved = await confirm({ title: "Delete checklist item?", description: `Delete “${item.title}”? This cannot be undone.`, confirmLabel: "Delete item", destructive: true });
    if (!approved) return;
    const result = await request(`/api/tenders/${tender.id}/requirements?requirementId=${item.id}`, "DELETE");
    if (result) setChecks((current) => current.filter((row) => row.id !== item.id));
  }

  async function deleteAttachment(item: Requirement) {
    const result = await request(`/api/tenders/${tender.id}/requirements/${item.id}/attachment`, "DELETE");
    if (result) setChecks((current) => current.map((row) => row.id === item.id ? { ...row, attachment_path: null, attachment_file_name: null } : row));
  }

  return <div className="mt-6 space-y-5">
    <Card className="sticky top-2 z-20 p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--betanor-blue)]">{tender.reference_number} · {String(tender.status).replaceAll("_", " ")}</p><h1 className="mt-1 truncate text-lg font-semibold text-[var(--betanor-navy)] sm:text-xl">{tender.title}</h1><p className="mt-1 text-xs text-[var(--betanor-muted)]">{tender.procuring_organization || "Organization not recorded"} · <span className={secondsLeft !== null && secondsLeft < 86_400 ? "font-semibold text-rose-700" : "font-semibold text-[var(--betanor-navy)]"}>{countdown}</span></p></div>
        <div className="flex min-w-0 items-center gap-3"><div className="min-w-28 flex-1"><div className="flex justify-between text-[10px] text-[var(--betanor-muted)]"><span>Preparation progress</span><span>{checks.length ? Math.round(checks.filter((item) => item.is_complete).length / checks.length * 100) : 0}%</span></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[var(--betanor-gold)]" style={{ width: `${checks.length ? Math.round(checks.filter((item) => item.is_complete).length / checks.length * 100) : 0}%` }} /></div></div><span className="whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[var(--betanor-navy)]">{checks.filter((item) => item.is_complete).length}/{checks.length} items</span></div>
      </div>
      {workflowStarted ? <nav aria-label="Tender preparation sections" className="mt-4 flex min-w-0 gap-2 overflow-x-auto border-t border-[var(--betanor-border)] pt-3 pb-1">{workspaceTabs.map(([value, label]) => <button key={value} type="button" aria-current={tab === value ? "page" : undefined} onClick={() => setTab(value)} className={`min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold transition ${tab === value ? "bg-[var(--betanor-navy)] text-white" : "border border-[var(--betanor-border)] text-[var(--betanor-muted)] hover:bg-slate-50"}`}>{label}</button>)}</nav> : null}
    </Card>

    <div className={tab === "overview" ? "space-y-6" : "hidden"}>
      <Card className="p-5 sm:p-6">
        {!workflowStarted ? <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><strong>This tender is awaiting its GO/NO-GO decision.</strong><p className="mt-1">Proposal preparation tabs become available after an authorized manager records GO. Use the draft register to record the decision.</p><Link href="/workspace/tenders?view=drafts" className="mt-2 inline-flex font-semibold underline">Return to Draft Tenders</Link></div> : null}
        <div className="flex flex-col justify-between gap-4 sm:flex-row">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Tender brief</p>
            <h2 className="mt-2 text-xl font-semibold text-[var(--betanor-navy)]">{tender.title}</h2>
            <p className="mt-1 text-sm text-[var(--betanor-muted)]">{tender.reference_number} · {tender.procuring_organization || "Organization not recorded"}</p>
          </div>
          <div className="flex flex-wrap items-start gap-2"><Badge tone={tender.status === "SUBMITTED" ? "success" : "info"}>{String(tender.status).replaceAll("_", " ")}</Badge>{canEdit && !locked ? <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen((value) => !value)}>{editOpen ? "Close editor" : "Edit tender"}</Button> : null}{canDelete && tender.status === "DRAFT" ? <Button type="button" variant="danger" size="sm" onClick={() => void deleteTender()} disabled={busy}>Delete</Button> : null}</div>
        </div>
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-[var(--betanor-muted)]">Submission deadline</dt><dd className="mt-1 font-semibold text-[var(--betanor-navy)]">{tender.submission_deadline ? new Date(tender.submission_deadline).toLocaleString("en-ET") : "Not set"}</dd></div>
          <div><dt className="text-xs text-[var(--betanor-muted)]">Estimated value</dt><dd className="mt-1 font-semibold text-[var(--betanor-navy)]">{tender.estimated_value ? `${tender.currency_code} ${Number(tender.estimated_value).toLocaleString()}` : "Not set"}</dd></div>
        </dl>
        {editOpen && canEdit && !locked ? <div className="mt-6 border-t border-[var(--betanor-border)] pt-5"><TenderRegistrationForm mode="edit" tender={tender} departments={departments} onCancel={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); setMessage("Tender details saved."); router.refresh(); }} /></div> : null}
        {canEdit ? <div className="mt-6 flex flex-wrap gap-2"><Button variant="outline" onClick={() => void post(`/api/tenders/${tender.id}/submission-letter`, {})} disabled={busy}>Prepare submission letter</Button>{!locked ? <Button onClick={() => void submit()} disabled={busy || !canSubmit}>Finalize submission</Button> : null}</div> : null}
        {message ? <p className="mt-3 text-sm text-[var(--betanor-muted)]" role="status">{message}</p> : null}
      </Card>

    </div>

    <div className={tab === "requirements" ? "space-y-6" : "hidden"}>
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div><h2 className="font-semibold text-[var(--betanor-navy)]">Submission checklist</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Group requirements by category. Attachments are optional; CPO and bank guarantees are not mandatory unless the tender requires them.</p></div>
          <span className="text-xs text-[var(--betanor-muted)]">{checks.filter((item) => item.is_complete).length}/{checks.length} complete</span>
        </div>
        {groups.length ? <div className="mt-5 space-y-6">{groups.map(([category, items]) => <section key={category} aria-label={category}>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--betanor-blue)]">{category}</h3>
          <div className="space-y-3">{items.map((item) => <article key={item.id} className="rounded-xl border border-[var(--betanor-border)] p-3 sm:p-4">
            <div className="flex items-start gap-3">
              <input type="checkbox" aria-label={`Mark ${item.title} complete`} className="mt-1 size-4 accent-[var(--betanor-blue)]" checked={item.is_complete} disabled={!canEdit || locked || busy} onChange={() => void updateComplete(item)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><h4 className="font-medium text-[var(--betanor-navy)]">{item.title}</h4><Badge tone={item.is_mandatory ? "warning" : "info"}>{item.is_mandatory ? "Required" : "Optional"}</Badge></div>
                {item.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--betanor-muted)]">{item.description}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge tone={item.review_status === "APPROVED" ? "success" : item.review_status === "PENDING" ? "warning" : item.review_status === "CHANGES_REQUESTED" ? "danger" : "info"}>
                    {item.review_status === "APPROVED" ? "Approved" : item.review_status === "PENDING" ? "Review requested" : item.review_status === "CHANGES_REQUESTED" ? "Changes requested" : "Not submitted for review"}
                  </Badge>
                  {item.reviewed_at ? <span className="text-[10px] text-[var(--betanor-muted)]">Reviewed {new Date(item.reviewed_at).toLocaleDateString("en-ET", { timeZone: "Africa/Addis_Ababa" })}</span> : null}
                </div>
                {item.review_note ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950"><strong>Review note:</strong> {item.review_note}</p> : null}
                {item.assignee_id || item.due_at ? <p className="mt-2 text-xs text-[var(--betanor-muted)]">{item.assignee_id ? `Assigned to ${staffOptions.find((staff) => staff.id === item.assignee_id)?.full_name || "staff member"}` : "Unassigned"}{item.due_at ? ` · Due ${new Date(item.due_at).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}` : ""}</p> : null}
                {item.attachment_file_name ? <div className="mt-2 flex flex-wrap items-center gap-3 text-xs"><a className="font-semibold text-[var(--betanor-blue)] underline" href={`/api/tenders/${tender.id}/requirements/${item.id}/attachment`} target="_blank" rel="noreferrer">📎 {item.attachment_file_name}</a><span className="text-[var(--betanor-muted)]">{item.attachment_size_bytes ? `${(Number(item.attachment_size_bytes) / 1024 / 1024).toFixed(1)} MB` : ""}</span>{canEdit && !locked ? <button type="button" className="text-rose-700 hover:underline" onClick={() => void deleteAttachment(item)}>Remove file</button> : null}</div> : null}
                {canEdit && !locked ? <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-[var(--betanor-blue)]">Edit checklist item</summary>
                  <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void saveItem(event, item)}>
                    <div className="sm:col-span-2"><FieldLabel required htmlFor={`title-${item.id}`}>Requirement</FieldLabel><Input id={`title-${item.id}`} name="title" defaultValue={item.title} required maxLength={240} /></div>
                    <div><FieldLabel htmlFor={`category-${item.id}`}>Category</FieldLabel><select id={`category-${item.id}`} name="category" defaultValue={item.category || "Other"} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{checklistCategories.map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
                    <label className="flex items-center gap-2 self-end pb-2 text-sm"><input name="isMandatory" type="checkbox" defaultChecked={item.is_mandatory} className="size-4 accent-[var(--betanor-blue)]" />Required to submit</label>
                    <div><FieldLabel htmlFor={`assignee-${item.id}`}>Assigned staff</FieldLabel><select id={`assignee-${item.id}`} name="assigneeId" defaultValue={item.assignee_id || ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Unassigned</option>{staffOptions.map((staff) => <option key={staff.id} value={staff.id}>{staff.full_name}</option>)}</select></div>
                    <div><FieldLabel htmlFor={`due-${item.id}`}>Deadline</FieldLabel><Input id={`due-${item.id}`} name="dueAt" type="datetime-local" defaultValue={localDateTimeValue(item.due_at)} /></div>
                    <div className="sm:col-span-2"><FieldLabel htmlFor={`description-${item.id}`}>Notes</FieldLabel><textarea id={`description-${item.id}`} name="description" defaultValue={item.description || ""} rows={2} maxLength={2000} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" /></div>
                    <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="submit" size="sm" variant="outline" disabled={busy}>Save changes</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void deleteItem(item)}>Delete item</Button></div>
                  </form>
                  <form className="mt-3 flex flex-col gap-2 border-t border-[var(--betanor-border)] pt-3 sm:flex-row sm:items-center" onSubmit={(event) => void uploadAttachment(event, item)}>
                    <Input name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.txt" aria-label="Optional checklist attachment" />
                    <Button type="submit" size="sm" variant="outline" disabled={busy}>Upload optional file</Button>
                  </form>
                </details> : null}
                {!locked && item.attachment_path && canEdit && (item.review_status === "NOT_REQUIRED" || item.review_status === "CHANGES_REQUESTED" || !item.review_status) ? <Button type="button" className="mt-3" size="sm" variant="outline" disabled={busy} onClick={() => void reviewRequirement(item, "request")}>Submit attached file for review</Button> : null}
                {!locked && item.review_status === "PENDING" && canReviewOffers ? <div className="mt-3 flex flex-wrap gap-2"><Button type="button" size="sm" disabled={busy} onClick={() => void reviewRequirement(item, "approve")}>Approve checklist file</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void reviewRequirement(item, "changes")}>Request changes</Button></div> : null}
              </div>
            </div>
          </article>)}</div>
        </section>)}</div> : <p className="mt-4 text-sm text-[var(--betanor-muted)]">No checklist items yet.</p>}
        {canEdit && !locked ? <form className="mt-5 grid gap-3 border-t border-[var(--betanor-border)] pt-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); void post(`/api/tenders/${tender.id}/requirements`, { title: data.get("title"), category: data.get("category"), description: data.get("description"), isMandatory: data.get("isMandatory") === "on", assigneeId: data.get("assigneeId"), dueAt: data.get("dueAt") });  }}>
          <div className="sm:col-span-2"><FieldLabel required htmlFor="new-requirement-title">New checklist item</FieldLabel><Input id="new-requirement-title" name="title" placeholder="e.g. Approved technical proposal" required maxLength={240} /></div>
          <div><FieldLabel htmlFor="new-requirement-category">Category</FieldLabel><select id="new-requirement-category" name="category" defaultValue="Technical" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{checklistCategories.map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input name="isMandatory" type="checkbox" className="size-4 accent-[var(--betanor-blue)]" />Required to submit</label>
          <div><FieldLabel htmlFor="new-requirement-assignee">Assigned staff</FieldLabel><select id="new-requirement-assignee" name="assigneeId" defaultValue="" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Unassigned</option>{staffOptions.map((staff) => <option key={staff.id} value={staff.id}>{staff.full_name}</option>)}</select></div>
          <div><FieldLabel htmlFor="new-requirement-due">Deadline</FieldLabel><Input id="new-requirement-due" name="dueAt" type="datetime-local" /></div>
          <div className="sm:col-span-2"><FieldLabel htmlFor="new-requirement-description">Notes</FieldLabel><textarea id="new-requirement-description" name="description" rows={2} maxLength={2000} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm" /></div>
          <div className="sm:col-span-2"><Button size="sm" type="submit" disabled={busy}>Add checklist item</Button><p className="mt-2 text-xs text-[var(--betanor-muted)]">New items are optional by default. Mark a requirement only when this tender makes it mandatory.</p></div>
        </form> : null}
      </Card>
    </div>

    <div className={tab === "technical" ? "space-y-6" : "hidden"}><TenderOfferEditor tenderId={tender.id} type="TECHNICAL" offer={offerMap.get("TECHNICAL")} versions={offerVersions} canEdit={canEdit && !locked} canReview={canReviewOffers} canViewFinancial={canViewFinancialOffer} companyName={companyName} onManageDocuments={() => setTab("requirements")} /></div>
    <div className={tab === "financial" ? "space-y-6" : "hidden"}><TenderOfferEditor tenderId={tender.id} type="FINANCIAL" offer={offerMap.get("FINANCIAL")} versions={offerVersions} canEdit={canEdit && !locked} canReview={canReviewOffers} canViewFinancial={canViewFinancialOffer} companyName={companyName} onManageDocuments={() => setTab("requirements")} /></div>
    <div className={tab === "documents" ? "space-y-6" : "hidden"}><Card className="p-4 sm:p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Supporting documents</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Only files approved by an authorized tender reviewer can be selected for the final submission package.</p>{checks.filter((item) => item.attachment_path).length ? <div className="mt-4 divide-y divide-[var(--betanor-border)]">{checks.filter((item) => item.attachment_path).map((item) => { const approved = item.review_status === "APPROVED"; return <div key={item.id} className="flex min-w-0 flex-wrap items-start gap-3 py-3 text-sm"><input type="checkbox" aria-label={`Include ${item.attachment_file_name || item.title} in final package`} checked={selectedDocuments.includes(item.id)} onChange={(event) => setSelectedDocuments((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} disabled={locked || !approved} className="mt-1 size-4 accent-[var(--betanor-blue)]"/><div className="min-w-0 flex-1"><strong className="block break-words text-[var(--betanor-navy)]">{item.attachment_file_name}</strong><span className="mt-0.5 block text-xs text-[var(--betanor-muted)]">{item.category || "Other"} · {item.is_complete ? "Marked complete" : "Not marked complete"}</span><span className={`mt-1 inline-block text-[10px] font-semibold ${approved ? "text-emerald-700" : "text-amber-800"}`}>{approved ? "Approved for package" : item.review_status === "PENDING" ? "Awaiting review" : item.review_status === "CHANGES_REQUESTED" ? "Changes requested" : "Not yet approved"}</span>{!approved && !locked ? <button type="button" onClick={() => setTab("requirements")} className="ml-3 text-[10px] font-semibold text-[var(--betanor-blue)] underline">Open checklist review</button> : null}</div><a href={`/api/tenders/${tender.id}/requirements/${item.id}/attachment?download=1`} className="shrink-0 text-xs font-semibold text-[var(--betanor-blue)]">Download</a></div>; })}</div> : <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-[var(--betanor-muted)]">No supporting files have been attached to checklist items yet. Add files in Requirements &amp; Checklist.</p>}</Card></div>
    <div className={tab === "guarantees" ? "space-y-6" : "hidden"}><TenderGuaranteesSection tenderId={tender.id} guarantees={guarantees} canManage={canGuarantee} locked={locked} /></div>
    <div className={tab === "tasks" ? "space-y-6" : "hidden"}><Card className="p-4 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Proposal tasks and assignments</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Link existing staff tasks so their owners, due dates and progress remain managed in the Tasks module.</p></div><Link href="/workspace/tasks" className="text-xs font-semibold text-[var(--betanor-blue)]">Open Tasks →</Link></div>{canAssignTasks && !locked ? <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px_auto]"><select value={taskId} onChange={(event) => setTaskId(event.target.value)} aria-label="Select existing task" className="min-h-10 min-w-0 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Choose an existing task</option>{availableTasks.filter((item) => !linkedTasks.some((linked) => linked.id === item.id)).map((item) => <option key={item.id} value={item.id}>{item.task_code ? `${item.task_code} · ` : ""}{item.title}</option>)}</select><select value={taskType} onChange={(event) => setTaskType(event.target.value)} aria-label="Tender task category" className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="PROPOSAL">Technical proposal</option><option value="COST_PROPOSAL">Cost proposal</option><option value="REQUIREMENT">Requirement</option><option value="REVIEW">Review</option><option value="OTHER">Other</option></select><Button type="button" size="sm" disabled={!taskId || busy} onClick={() => void linkTask()}>Link task</Button></div> : null}{linkedTasks.length ? <div className="mt-4 divide-y divide-[var(--betanor-border)]">{linkedTasks.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="break-words text-sm font-semibold text-[var(--betanor-navy)]">{item.task_code ? `${item.task_code} · ` : ""}{item.title}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{item.task_type.replaceAll("_", " ")} · {item.status.replaceAll("_", " ")}{item.due_on ? ` · Due ${item.due_on}` : ""}</p></div><div className="flex gap-3"><Link className="text-xs font-semibold text-[var(--betanor-blue)]" href={`/workspace/tasks/${item.id}`}>Open task</Link>{canAssignTasks && !locked ? <button type="button" className="text-xs font-semibold text-rose-700" onClick={() => void unlinkTask(item)}>Unlink</button> : null}</div></div>)}</div> : <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-[var(--betanor-muted)]">No tasks are linked to this tender yet.</p>}</Card></div>
    <div className={tab === "review" ? "space-y-6" : "hidden"}><Card className="p-4 sm:p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Offer review and approval</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Submit offers for review from their editor. Only users with tender offer review permission can approve or return them.</p><div className="mt-4 grid gap-3 md:grid-cols-2">{(["TECHNICAL", "FINANCIAL"] as const).map((type) => { const offer = offerMap.get(type); return <button key={type} type="button" onClick={() => setTab(type === "TECHNICAL" ? "technical" : "financial")} className="min-w-0 rounded-xl border border-[var(--betanor-border)] p-4 text-left hover:border-[var(--betanor-gold)]"><span className="block text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">{type === "FINANCIAL" ? "Confidential · " : ""}{type} Offer</span><strong className="mt-2 block break-words text-[var(--betanor-navy)]">{offer?.title || "Not started"}</strong><span className="mt-1 block text-xs text-[var(--betanor-muted)]">{offer ? `${offer.status.replaceAll("_", " ")} · Version ${offer.version}` : "Open editor to prepare"}</span>{offer?.review_note ? <span className="mt-2 block break-words text-xs text-amber-900">{offer.review_note}</span> : null}</button>; })}</div></Card></div>
    <div className={tab === "submission" ? "space-y-6" : "hidden"}><Card className="p-4 sm:p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Final submission package</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Select the files to preserve, verify mandatory items, and record where and how the package was delivered.</p>{finalSubmission ? <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p className="text-sm font-semibold text-emerald-950">Final submission recorded · {finalSubmission.submission_method || "Method not specified"}</p><p className="mt-1 text-xs text-emerald-900">{finalSubmission.confirmation_number || "No receipt number recorded"}{finalSubmission.portal_or_location ? ` · ${finalSubmission.portal_or_location}` : ""} · {new Date(finalSubmission.submission_time).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}</p><p className="mt-2 break-all font-mono text-[10px] text-emerald-900">SHA-256 {finalSubmission.content_hash}</p><p className="mt-2 text-xs text-emerald-900">Technical v{finalSubmission.technical_proposal_version || "—"} · Financial v{finalSubmission.financial_proposal_version || "—"} · Guarantee {finalSubmission.guarantee_reference || "—"}</p></div> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2"><div><FieldLabel htmlFor="submission-method">Submission method</FieldLabel><select id="submission-method" value={submissionMethod} onChange={(event) => setSubmissionMethod(event.target.value)} disabled={locked} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option>Email</option><option>Physical delivery</option><option>External portal</option></select></div><div><FieldLabel htmlFor="submission-place">Portal or physical location</FieldLabel><Input id="submission-place" value={submissionPlace} onChange={(event) => setSubmissionPlace(event.target.value)} disabled={locked} placeholder="Portal URL, office or receiving desk" /></div><div><FieldLabel htmlFor="submission-confirmation">Receipt / confirmation number</FieldLabel><Input id="submission-confirmation" value={confirmationNumber} onChange={(event) => setConfirmationNumber(event.target.value)} disabled={locked} /></div><div className="flex items-end">{canEdit && !locked ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void post(`/api/tenders/${tender.id}/submission-letter`, {})}>Prepare Betanor submission letter</Button> : null}</div></div>{submissionMethod === "Email" ? <div className="mt-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-950"><p>Compose the message and attach the approved files from the linked Betanor mailbox. After sending, return here and record the email submission so the final record captures the same selected package.</p><a className="mt-3 inline-flex min-h-9 items-center rounded-lg bg-[var(--betanor-navy)] px-3 text-xs font-semibold text-white" href={`/workspace/emails/new?${new URLSearchParams({ relatedModule: "tenders", relatedId: tender.id, relatedLabel: `${tender.reference_number} · ${tender.title}`, to: String(tender.submission_contact || ""), subject: `Tender submission · ${tender.reference_number}` }).toString()}`}>Compose tender submission email</a></div> : <a className="mt-4 inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-blue)]" href={`/api/tenders/${tender.id}/submission/package?${selectedDocuments.map((documentId) => `documentId=${encodeURIComponent(documentId)}`).join("&")}`}>Download and preview ZIP package</a>}<div className="mt-4 rounded-xl border border-[var(--betanor-border)] p-4"><p className="text-sm font-semibold text-[var(--betanor-navy)]">Submission checks</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{checks.filter((item) => item.is_mandatory && item.is_complete).length}/{checks.filter((item) => item.is_mandatory).length} mandatory checklist items complete. No guarantee is treated as required unless the tender checklist says so.</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{selectedDocuments.length} supporting files selected · technical offer {offerMap.get("TECHNICAL")?.status?.toLowerCase().replaceAll("_", " ") || "not started"} · financial offer {offerMap.get("FINANCIAL")?.status?.toLowerCase().replaceAll("_", " ") || "not started"}</p>{offers.some((offer) => offer.status !== "APPROVED") ? <p className="mt-2 text-xs font-medium text-amber-800">Every saved offer needs approval before final submission.</p> : null}</div>{canSubmit && !locked ? <Button type="button" className="mt-4" disabled={busy || checks.some((item) => item.is_mandatory && !item.is_complete) || offers.some((offer) => offer.status !== "APPROVED")} onClick={() => void submit()}>{submissionMethod === "Email" ? "Record email submission" : "Preview and record final submission"}</Button> : null}{locked ? <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Submitted package is locked. Exact submission records are immutable.</p> : null}{message ? <p role="status" className="mt-3 text-sm text-[var(--betanor-muted)]">{message}</p> : null}</Card></div>
    <div className={tab === "history" ? "space-y-6" : "hidden"}><Card className="p-4 sm:p-6"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Communication and activity history</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Tender decisions, linked tasks, offer reviews, and staff notes are recorded here. Use the email link to keep correspondence connected to this tender.</p></div>{canEdit && !locked ? <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void addActivity(event)}><Input value={activityNote} onChange={(event) => setActivityNote(event.target.value)} maxLength={5000} placeholder="Add an internal tender note" aria-label="Internal tender note"/><Button type="submit" size="sm" disabled={busy || activityNote.trim().length < 2}>Add note</Button></form> : null}<a className="mt-4 inline-flex text-xs font-semibold text-[var(--betanor-blue)]" href={`/workspace/emails/new?${new URLSearchParams({ relatedModule: "tenders", relatedId: tender.id, relatedLabel: `${tender.reference_number} · ${tender.title}`, subject: `Tender update · ${tender.reference_number}` }).toString()}`}>Compose linked tender email →</a>{linkedEmails.length ? <section className="mt-4 rounded-xl border border-[var(--betanor-border)] p-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">Linked correspondence</h3><div className="mt-2 divide-y divide-[var(--betanor-border)]">{linkedEmails.map((email) => <a key={email.id} href={`/workspace/emails/${email.id}`} className="flex min-w-0 flex-col gap-1 py-2 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"><span className="break-words text-sm font-medium text-[var(--betanor-navy)]">{email.subject}</span><span className="shrink-0 text-xs text-[var(--betanor-muted)]">{email.status} · {new Date(email.sent_at || email.created_at).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}</span></a>)}</div></section> : null}<ol className="mt-4 space-y-2">{activities.map((activity) => <li key={activity.id} className="rounded-lg border border-[var(--betanor-border)] px-3 py-3"><p className="text-xs font-semibold text-[var(--betanor-navy)]">{activity.activity_type.replaceAll("_", " ")}</p>{activity.body ? <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--betanor-text)]">{activity.body}</p> : null}<time className="mt-2 block text-[10px] text-[var(--betanor-muted)]">{new Date(activity.created_at).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}</time></li>)}</ol>{!activities.length ? <p className="mt-4 text-sm text-[var(--betanor-muted)]">No activity has been recorded yet.</p> : null}</Card></div>
  </div>;
}
