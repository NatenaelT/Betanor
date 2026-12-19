"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ReusableClauseField } from "@/components/employment/reusable-clause-field";
import type { EmploymentClauseTemplate } from "@/lib/employment/clause-templates";

type Row = Record<string, unknown>;
type PermissionSet = { approve: boolean; publish: boolean; sign: boolean; inviteSignature: boolean; finalizeSign: boolean; finalizeApprove: boolean; archive: boolean; compensation: boolean; compensationRead: boolean; commission: boolean; deliverables: boolean; performance: boolean };
type Detail = { agreement: Row; employee: Row; versions: Row[]; amendments: Row[]; compensation: Row[]; commissions: Row[]; commissionRules: Row[]; deliverables: Row[]; reviews: Row[]; employees: Row[]; templates: Row[]; clauseTemplates: EmploymentClauseTemplate[]; canManageTemplates: boolean; kpis: Row[]; canManage: boolean; canSeeHistory: boolean; isOwner: boolean; permissions: PermissionSet; signingRequest: Row; currentActorName: string };
type Props = { agreementId: string };

const panel = "rounded-2xl border border-[var(--betanor-border)] bg-white p-4 shadow-sm sm:p-6";
const field = "min-h-10 w-full rounded-lg border border-[var(--betanor-field-border)] bg-white px-3 py-2 text-sm text-[var(--betanor-text)] outline-none focus:border-[var(--betanor-blue)] focus:ring-2 focus:ring-blue-100";
const labelClass = "mb-1.5 block text-xs font-semibold text-[var(--betanor-muted)]";

function text(value: unknown) { return value == null ? "" : String(value); }
function pretty(value: unknown) { return text(value).replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase()); }
function etb(value: unknown) { return value == null ? "Variable" : `ETB ${Number(value).toLocaleString("en-ET", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function dateToday() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(new Date()); }
function FormField({ name, label, defaultValue, type = "text", required = false, textarea = false }: { name: string; label: string; defaultValue?: unknown; type?: string; required?: boolean; textarea?: boolean }) {
  return <label className="block"><span className={labelClass}>{label}{required ? <span className="ml-1 text-rose-600">*</span> : null}</span>{textarea ? <textarea name={name} defaultValue={text(defaultValue)} rows={3} required={required} className={`${field} min-h-24`} /> : <input name={name} type={type} defaultValue={text(defaultValue)} required={required} className={field} />}</label>;
}
function SelectField({ name, label, value, options }: { name: string; label: string; value: string; options: [string, string][] }) {
  return <label className="block"><span className={labelClass}>{label}</span><select name={name} defaultValue={value} className={field}>{options.map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}</select></label>;
}
function Message({ children, kind = "error" }: { children: string; kind?: "error" | "success" }) { return <p role="status" className={`rounded-lg px-3 py-2 text-sm ${kind === "error" ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{children}</p>; }

type EditableRecord = { kind: string; row: Row };
const editFields: Record<string, { name: string; label: string; type?: string; textarea?: boolean; options?: [string,string][] }[]> = {
  compensation: [
    { name:"label",label:"Component name" }, { name:"amount",label:"Amount (ETB)",type:"number" },
    { name:"frequency",label:"Frequency",options:[["monthly","Monthly"],["annual","Annual"],["one_time","One time"],["per_unit","Per unit"]] },
    { name:"effective_from",label:"Effective from",type:"date" }, { name:"effective_to",label:"Effective to",type:"date" },
    { name:"notes",label:"Notes",textarea:true },
  ],
  commission: [
    { name:"description",label:"Earning description" }, { name:"source_reference",label:"Source reference" },
    { name:"basis_amount",label:"Verified basis amount",type:"number" }, { name:"amount",label:"Commission amount",type:"number" }, { name:"earned_on",label:"Earned date",type:"date" },
  ],
  commission_rule: [
    { name:"name",label:"Rule name" },
    { name:"basis",label:"Calculation basis",options:[["successful_sales","Successful sales"],["accepted_quotation","Accepted quotation"],["awarded_tender","Awarded tender"],["collected_payment","Collected customer payment"],["revenue","Revenue"],["gross_margin","Gross profit"],["completed_assignment","Completed assignment"],["fixed_amount","Fixed amount"],["other","Other"]] },
    { name:"rate",label:"Rate or fixed amount",type:"number" },
    { name:"payment_schedule",label:"Payment schedule",options:[["monthly","Monthly"],["quarterly","Quarterly"],["on_collection","On collection"],["on_acceptance","On acceptance"],["one_time","One time"]] },
    { name:"effective_from",label:"Effective from",type:"date" }, { name:"effective_to",label:"Effective to",type:"date" },
    { name:"minimum_basis_amount",label:"Minimum eligible basis",type:"number" }, { name:"maximum_amount",label:"Maximum amount",type:"number" },
  ],
  deliverable: [
    { name:"title",label:"Deliverable title" }, { name:"starts_on",label:"Start date",type:"date" }, { name:"due_on",label:"Due date",type:"date" },
    { name:"description",label:"Description",textarea:true }, { name:"expected_output",label:"Expected output",textarea:true },
    { name:"acceptance_criteria",label:"Acceptance criteria",textarea:true }, { name:"weight",label:"Contribution weight (%)",type:"number" }, { name:"payment_amount",label:"Payment amount (ETB)",type:"number" },
  ],
  amendment: [
    { name:"amendment_type",label:"Amendment type",options:[["compensation","Compensation"],["role","Position / role"],["department","Department"],["scope","Scope of work"],["schedule","Work schedule"],["benefits","Benefits"],["term","Contract term"],["other","Other"]] },
    { name:"effective_on",label:"Effective date",type:"date" }, { name:"reason",label:"Reason",textarea:true }, { name:"proposed_changes",label:"Proposed changes (JSON)",textarea:true },
  ],
  review: [
    { name:"period_start",label:"Review period start",type:"date" }, { name:"period_end",label:"Review period end",type:"date" },
    { name:"next_review_on",label:"Next review",type:"date" }, { name:"summary",label:"Review summary",textarea:true },
  ],
};

function RecordEditDialog({ record, busy, onClose, onSubmit, kpis, deliverables }: { record: EditableRecord; busy: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; kpis: Row[]; deliverables: Row[] }) {
  const row = record.row;
  return <div role="dialog" aria-modal="true" aria-labelledby="record-edit-title" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-3 sm:p-5">
    <form onSubmit={onSubmit} className="my-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-6">
      <div className="flex items-start justify-between gap-4"><div><h2 id="record-edit-title" className="text-lg font-semibold text-[var(--betanor-navy)]">Edit {pretty(record.kind)}</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Changes are recorded in agreement history.</p></div><button type="button" onClick={onClose} aria-label="Close editor" className="rounded-lg px-2 py-1 text-lg text-[var(--betanor-muted)] hover:bg-slate-100">×</button></div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">{(editFields[record.kind] || []).map((spec) => spec.options ? <SelectField key={spec.name} name={spec.name} label={spec.label} value={text(row[spec.name])} options={spec.options} /> : <FormField key={spec.name} name={spec.name} label={spec.label} type={spec.type} textarea={spec.textarea} defaultValue={spec.name === "proposed_changes" ? JSON.stringify(row.proposed_changes || {}, null, 2) : row[spec.name]} />)}
        {record.kind === "compensation" ? <div className="flex flex-wrap gap-5 sm:col-span-2"><label className="flex items-center gap-2 text-sm"><input name="taxable" type="checkbox" defaultChecked={row.taxable !== false} /> Taxable</label><label className="flex items-center gap-2 text-sm"><input name="pensionable" type="checkbox" defaultChecked={row.pensionable === true} /> Pensionable</label></div> : null}
        {record.kind === "review" && Array.isArray(row.items) ? <div className="space-y-3 sm:col-span-2">{(row.items as Row[]).map((item,index) => <fieldset key={text(item.id || index)} className="grid gap-3 rounded-xl border border-[var(--betanor-border)] p-3 sm:grid-cols-2 lg:grid-cols-3"><legend className="px-1 text-xs font-semibold">Criterion {index+1}</legend>
          <FormField name={`criterion_${index}`} label="Measurable objective" defaultValue={item.criterion} required />
          <SelectField name={`method_${index}`} label="Scoring method" value={text(item.measurement_method)||"higher_is_better"} options={[["higher_is_better","Higher is better"],["lower_is_better","Lower is better"],["binary","Complete / not complete"]]} />
          <SelectField name={`kpi_${index}`} label="Linked KPI" value={text(item.kpi_id)} options={[["","No KPI link"],...kpis.map((kpi)=>[text(kpi.id),`${text(kpi.name)} · ${text(kpi.unit)}`] as [string,string])]} />
          <SelectField name={`deliverable_${index}`} label="Linked deliverable" value={text(item.deliverable_id)} options={[["","No deliverable link"],...deliverables.map((deliverable)=>[text(deliverable.id),text(deliverable.title)] as [string,string])]} />
          <FormField name={`baseline_${index}`} label="Baseline" type="number" defaultValue={item.baseline_value} />
          <FormField name={`target_${index}`} label="Target" type="number" defaultValue={item.target_value} required />
          <FormField name={`actual_${index}`} label="Actual result" type="number" defaultValue={item.actual_value} required />
          <FormField name={`weight_${index}`} label="Weight (%)" type="number" defaultValue={item.weight} required />
          <SelectField name={`frequency_${index}`} label="Measurement frequency" value={text(item.measurement_frequency)||"monthly"} options={[["weekly","Weekly"],["monthly","Monthly"],["quarterly","Quarterly"],["annual","Annual"]]} />
          <FormField name={`source_${index}`} label="Data source" defaultValue={item.data_source} />
        </fieldset>)}</div> : null}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy?"Saving…":"Save changes"}</Button></div>
    </form>
  </div>;
}

function PerformanceReviewForm({ busy, kpis, deliverables, onSubmit }: { busy: boolean; kpis: Row[]; deliverables: Row[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <form onSubmit={onSubmit} className="mt-4 space-y-4">
    <div className="grid gap-3 sm:grid-cols-3"><FormField name="period_start" label="Review period start" type="date" required /><FormField name="period_end" label="Review period end" type="date" required /><FormField name="next_review_on" label="Next review" type="date" /></div>
    {[1,2,3].map((number) => <fieldset key={number} className="grid gap-3 rounded-xl border border-[var(--betanor-border)] p-3 sm:grid-cols-2 lg:grid-cols-3"><legend className="px-1 text-xs font-semibold text-[var(--betanor-muted)]">Criterion {number} {number === 1 ? "(required)" : "(optional)"}</legend>
      <FormField name={`criterion_${number}`} label="Measurable objective" required={number === 1} />
      <SelectField name={`method_${number}`} label="Scoring method" value="higher_is_better" options={[["higher_is_better","Higher is better"],["lower_is_better","Lower is better"],["binary","Complete / not complete"]]} />
      <SelectField name={`kpi_${number}`} label="Linked KPI" value="" options={[["","No KPI link"],...kpis.map((kpi)=>[text(kpi.id),`${text(kpi.name)} · ${text(kpi.unit)}`] as [string,string])]} />
      <SelectField name={`deliverable_${number}`} label="Linked deliverable" value="" options={[["","No deliverable link"],...deliverables.map((item)=>[text(item.id),text(item.title)] as [string,string])]} />
      <FormField name={`baseline_${number}`} label="Baseline" type="number" />
      <FormField name={`target_${number}`} label="Target" type="number" required={number === 1} />
      <FormField name={`actual_${number}`} label="Actual result" type="number" required={number === 1} />
      <FormField name={`weight_${number}`} label="Weight (%)" type="number" required={number === 1} />
      <SelectField name={`frequency_${number}`} label="Measurement frequency" value="monthly" options={[["weekly","Weekly"],["monthly","Monthly"],["quarterly","Quarterly"],["annual","Annual"]]} />
      <FormField name={`source_${number}`} label="Data source" />
    </fieldset>)}
    <FormField name="summary" label="Review summary" textarea />
    <div className="flex justify-end"><Button disabled={busy}>Create review draft</Button></div>
  </form>;
}

function RecordViewDialog({ record, onClose }: { record: EditableRecord; onClose: () => void }) {
  return <div role="dialog" aria-modal="true" aria-labelledby="record-view-title" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-3 sm:p-5"><div className="my-auto max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-6"><div className="flex items-start justify-between gap-4"><h2 id="record-view-title" className="text-lg font-semibold text-[var(--betanor-navy)]">{pretty(record.kind)} details</h2><button type="button" onClick={onClose} aria-label="Close details" className="rounded-lg px-2 py-1 text-lg text-[var(--betanor-muted)] hover:bg-slate-100">×</button></div><dl className="mt-4 grid gap-3 sm:grid-cols-2">{Object.entries(record.row).filter(([key])=>!key.startsWith("id")&&key!=="created_by"&&key!=="approved_by"&&key!=="paid_at"&&key!=="payslip_id").map(([key,value])=><div key={key} className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs font-semibold text-[var(--betanor-muted)]">{pretty(key)}</dt><dd className="mt-1 break-words whitespace-pre-wrap text-sm text-[var(--betanor-text)]">{typeof value==="object"&&value!==null?JSON.stringify(value):text(value)||"—"}</dd></div>)}</dl><div className="mt-5 flex justify-end"><Button onClick={onClose}>Close</Button></div></div></div>;
}

function ContractVersionDialog({ version, onClose }: { version: Row; onClose: () => void }) {
  const snapshot = version.snapshot && typeof version.snapshot === "object" ? version.snapshot as Row : {};
  const fields = Object.entries(snapshot).filter(([key]) => !["id","workspace_id","employee_id","created_by","updated_by","approved_by","published_by","signed_by","source_contract_id"].includes(key));
  return <div role="dialog" aria-modal="true" aria-labelledby="contract-version-title" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-3 sm:p-5"><section className="my-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-7"><div className="flex items-start justify-between gap-4"><div><h2 id="contract-version-title" className="text-xl font-semibold text-[var(--betanor-navy)]">Version {text(version.version_number)} · {pretty(version.event_type)}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Read-only historical snapshot · {text(version.created_at)}</p></div><button type="button" onClick={onClose} aria-label="Close version snapshot" className="rounded-lg px-2 py-1 text-xl text-[var(--betanor-muted)] hover:bg-slate-100">×</button></div><dl className="mt-5 grid gap-3 sm:grid-cols-2">{fields.map(([key,value])=><div key={key} className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs font-semibold text-[var(--betanor-muted)]">{pretty(key)}</dt><dd className="mt-1 break-words whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{typeof value==="object"&&value!==null?JSON.stringify(value,null,2):text(value)||"—"}</dd></div>)}</dl><div className="mt-4 rounded-lg border border-[var(--betanor-border)] p-3"><p className="text-xs font-semibold text-[var(--betanor-muted)]">Integrity hash</p><code className="mt-1 block break-all text-xs">SHA-256 {text(version.content_hash)}</code><p className="mt-2 text-xs text-[var(--betanor-muted)]">This hash supports integrity checks and is not a legal digital signature.</p></div><div className="mt-5 flex justify-end"><Button onClick={onClose}>Close</Button></div></section></div>;
}

export function EmploymentContractDetail({ agreementId }: Props) {
  const router = useRouter();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("overview");
  const [pendingAction, setPendingAction] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ kind: string; row: Row } | null>(null);
  const [editingRecord, setEditingRecord] = useState<EditableRecord | null>(null);
  const [viewingRecord, setViewingRecord] = useState<EditableRecord | null>(null);
  const [viewingVersion, setViewingVersion] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companyConsent, setCompanyConsent] = useState(false);

  const reload = useCallback(async () => {
    setError("");
    const response = await fetch(`/api/employment-contracts/${agreementId}`, { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { setError(body.error || "Could not load this agreement."); return; }
    setDetail(body as Detail);
    if (body.currentActorName) setCompanyName(String(body.currentActorName));
  }, [agreementId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const response = await fetch(`/api/employment-contracts/${agreementId}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!active) return;
      if (!response.ok) { setError(body.error || "Could not load this agreement."); return; }
      setDetail(body as Detail);
      if (body.currentActorName) setCompanyName(String(body.currentActorName));
    })().catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Could not load this agreement."); });
    return () => { active = false; };
  }, [agreementId]);
  const agreement = detail?.agreement;
  const signed = ["signed", "active", "suspended", "expiring", "renewed", "completed", "expired", "terminated", "archived"].includes(text(agreement?.workflow_status));
  const canEdit = Boolean(detail?.canManage && agreement?.workflow_status === "draft");
  const employeeName = useMemo(() => `${text(detail?.employee?.first_name)} ${text(detail?.employee?.last_name)}`.trim(), [detail?.employee]);

  async function viewVersion(versionId: string) {
    setError("");
    try {
      const response = await fetch(`/api/employment-contracts/${agreementId}/versions/${versionId}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Historical agreement snapshot could not be loaded.");
      setViewingVersion(body.version as Row);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Historical agreement snapshot could not be loaded.");
    }
  }

  async function send(url: string, method: string, payload?: unknown) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method, headers: payload ? { "content-type": "application/json" } : undefined, body: payload ? JSON.stringify(payload) : undefined });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The action could not be completed.");
      setNotice(body.message || body.warning || "Saved successfully.");
      await reload();
      return body;
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The action could not be completed."); return null; }
    finally { setBusy(false); }
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload: Row = Object.fromEntries(form.entries());
    payload.benefits = text(payload.benefits).split("\n").map((part) => part.trim()).filter(Boolean);
    payload.pension_eligible = form.get("pension_eligible") === "on";
    await send(`/api/employment-contracts/${agreementId}`, "PATCH", payload);
  }

  async function createRelated(event: FormEvent<HTMLFormElement>, kind: string) {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement); const payload: Row = Object.fromEntries(form.entries());
    if (kind === "compensation") { payload.taxable = form.get("taxable") === "on"; payload.pensionable = form.get("pensionable") === "on"; }
    if (kind === "review") {
      payload.items = [1, 2, 3].map((n) => ({ criterion: text(payload[`criterion_${n}`]), baseline_value: payload[`baseline_${n}`] === "" ? null : Number(payload[`baseline_${n}`]), target_value: payload[`target_${n}`] === "" ? null : Number(payload[`target_${n}`]), actual_value: payload[`actual_${n}`] === "" ? null : Number(payload[`actual_${n}`]), weight: payload[`weight_${n}`] === "" ? null : Number(payload[`weight_${n}`]), measurement_method: payload[`method_${n}`] || "higher_is_better", measurement_frequency: payload[`frequency_${n}`] || "monthly", data_source: payload[`source_${n}`] || null, kpi_id: payload[`kpi_${n}`] || null, deliverable_id: payload[`deliverable_${n}`] || null })).filter((item) => item.criterion);
      for (const key of Object.keys(payload)) if (/^(criterion|target|actual|weight|method|baseline|frequency|source|kpi|deliverable)_/.test(key)) delete payload[key];
    }
    const result = await send(`/api/employment-contracts/${agreementId}/related`, "POST", { ...payload, kind });
    if (result) formElement.reset();
  }

  async function rowAction(kind: string, id: string, action: string, extra: Row = {}) {
    await send(`/api/employment-records/${kind}/${id}/actions`, "POST", { action, ...extra });
  }

  async function saveRecordEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingRecord) return;
    const form = new FormData(event.currentTarget);
    const payload: Row = Object.fromEntries(form.entries());
    const kind = editingRecord.kind;
    if (kind === "compensation") { payload.taxable = form.get("taxable") === "on"; payload.pensionable = form.get("pensionable") === "on"; }
    if (kind === "amendment") {
      try { payload.proposed_changes = JSON.parse(text(payload.proposed_changes) || "{}"); }
      catch { setError("Proposed changes must be valid JSON."); return; }
    }
    if (kind === "review") {
      const items = Array.isArray(editingRecord.row.items) ? editingRecord.row.items as Row[] : [];
      payload.items = items.map((item,index)=>({ criterion:form.get(`criterion_${index}`), measurement_method:form.get(`method_${index}`), baseline_value:form.get(`baseline_${index}`), target_value:form.get(`target_${index}`), actual_value:form.get(`actual_${index}`), weight:form.get(`weight_${index}`), measurement_frequency:form.get(`frequency_${index}`), data_source:form.get(`source_${index}`), kpi_id:form.get(`kpi_${index}`), deliverable_id:form.get(`deliverable_${index}`) }));
    }
    const result = await send(`/api/employment-records/${kind}/${text(editingRecord.row.id)}`, "PATCH", payload);
    if (result) setEditingRecord(null);
  }
  async function deleteRow(kind: string, row: Row) {
    setPendingDelete({ kind, row });
  }
  async function confirmDeleteRow() {
    if (!pendingDelete) return;
    const result = await send(`/api/employment-records/${pendingDelete.kind}/${text(pendingDelete.row.id)}`, "DELETE");
    if (result) setPendingDelete(null);
  }
  async function deleteDraft() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/employment-contracts/${agreementId}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Draft could not be deleted.");
      router.push("/workspace/employment-contracts"); router.refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Draft could not be deleted."); setPendingAction(""); }
    finally { setBusy(false); }
  }

  async function contractAction(action: string) {
    const result = await send(`/api/employment-contracts/${agreementId}/actions`, "POST", { action, reason });
    if (action === "renew" && result?.agreement?.new_agreement?.id) router.push(`/workspace/employment-contracts/${result.agreement.new_agreement.id}`);
    setPendingAction(""); setReason("");
  }

  async function sendForEmployeeAcceptance() {
    const result = await send(`/api/employment-contracts/${agreementId}/signing`, "POST", { action: "invite" });
    if (result) await reload();
  }

  async function executeAgreement(companyAction: "sign" | "approve") {
    if (!companyConsent) { setError("Confirm the company execution statement before continuing."); return; }
    const result = await send(`/api/employment-contracts/${agreementId}/signing`, "POST", {
      action: "execute", companyAction, name: companyName, consent: companyConsent,
    });
    if (result) { setCompanyConsent(false); await reload(); }
  }

  if (!detail) return <main className="mx-auto max-w-6xl px-4 py-8">{error ? <Message>{error}</Message> : <p className="text-sm text-[var(--betanor-muted)]">Loading employment agreement…</p>}</main>;
  const status = text(agreement?.workflow_status);
  const tabs = ["overview", "compensation", "commissions", "deliverables", "performance", "amendments", "history"];

  return <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
    <div className="flex flex-wrap items-center gap-2 text-sm"><Link href="/workspace/employment-contracts" className="font-medium text-[var(--betanor-blue)] hover:underline">Employment agreements</Link><span className="text-[var(--betanor-muted)]">/</span><span className="text-[var(--betanor-muted)]">{text(agreement?.contract_number)}</span></div>
    <section className="flex flex-col justify-between gap-4 rounded-2xl bg-[var(--betanor-navy)] p-5 text-white sm:p-7 lg:flex-row lg:items-end"><div><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-semibold uppercase tracking-[0.15em] text-blue-100">{text(agreement?.contract_number)}</p><Badge tone={status === "active" || status === "signed" ? "success" : status === "draft" ? "draft" : "info"}>{pretty(status)}</Badge></div><h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{text(agreement?.title)}</h1><p className="mt-2 text-sm text-blue-100">{employeeName} · {text(detail.employee?.employee_number)} · {text(detail.employee?.position_title) || "Position not set"}</p></div><div className="flex flex-wrap gap-2">{detail.permissions.compensationRead ? <a href={`/api/employment-contracts/${agreementId}/documents/pdf`}><Button variant="secondary">Download PDF</Button></a> : null}{agreement?.generated_docx_path && detail.permissions.compensationRead ? <a href={`/api/employment-contracts/${agreementId}/documents/docx`}><Button variant="secondary">Download Word</Button></a> : null}</div></section>
    {error ? <Message>{error}</Message> : null}{notice ? <Message kind="success">{notice}</Message> : null}

    <nav aria-label="Agreement sections" className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--betanor-border)] bg-white p-1">{tabs.map((item) => <button key={item} onClick={() => setTab(item)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold capitalize sm:px-4 ${tab === item ? "bg-[var(--betanor-navy)] text-white" : "text-[var(--betanor-muted)] hover:bg-slate-50"}`}>{item}</button>)}</nav>

    {tab === "overview" ? <div className="space-y-5">
      {!signed && (detail.canManage || detail.permissions.publish || detail.permissions.sign || detail.permissions.approve) ? <Card className={`${panel} !p-0`}><details open={canEdit}><summary className="cursor-pointer list-none px-4 py-4 font-semibold text-[var(--betanor-navy)] sm:px-6">{canEdit ? "Edit draft agreement" : "Agreement actions"} <span className="ml-2 text-xs font-normal text-[var(--betanor-muted)]">{canEdit ? "Fields are saved only while this agreement remains a draft." : "Advance the agreement through its controlled review and signature stages."}</span></summary>{canEdit ? <form onSubmit={saveDraft} className="grid gap-4 border-t border-[var(--betanor-border)] p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
        <FormField name="title" label="Agreement title" defaultValue={agreement?.title} required />
        <FormField name="starts_on" label="Start date" type="date" defaultValue={agreement?.starts_on} required />
        <FormField name="ends_on" label="End date" type="date" defaultValue={agreement?.ends_on} />
        <SelectField name="employment_type" label="Employment or service classification" value={text(agreement?.employment_type)} options={[["full_time","Full time"],["part_time","Part time"],["permanent","Permanent"],["fixed_term","Fixed term"],["temporary","Temporary"],["probationary","Probationary"],["consultancy","Consultancy"],["freelance","Freelance"],["commission_based","Commission based"],["deliverable_based","Deliverable based"],["project_based","Project based"],["internship","Internship"],["retainer","Retainer"],["independent_contractor","Independent contractor"],["service_agreement","Service agreement"]]} />
        <SelectField name="duration_type" label="Duration" value={text(agreement?.duration_type)} options={[["permanent","Permanent"],["fixed_term","Fixed term"],["temporary","Temporary"],["project_based","Project based"],["deliverable_based","Deliverable based"],["internship","Internship"],["consultancy","Consultancy"],["freelance","Freelance"],["retainer","Retainer"],["service_agreement","Service agreement"]]} />
        <SelectField name="work_arrangement" label="Working arrangement" value={text(agreement?.work_arrangement)} options={[["onsite","On site"],["remote","Remote"],["hybrid","Hybrid"]]} />
        <SelectField name="compensation_model" label="Compensation model" value={text(agreement?.compensation_model)} options={[["fixed_monthly","Fixed monthly"],["hourly","Hourly"],["daily","Daily"],["weekly","Weekly"],["commission_only","Commission only"],["base_plus_commission","Base + commission"],["performance_bonus","Performance bonus"],["deliverable_based","Deliverable based"],["project_based","Project based"],["retainer","Retainer"],["mixed","Mixed"]]} />
        <FormField name="salary_amount" label="Base salary or rate (ETB)" type="number" defaultValue={agreement?.salary_amount} />
        <FormField name="weekly_hours" label="Hours per week" type="number" defaultValue={agreement?.weekly_hours} />
        <FormField name="work_location" label="Work location" defaultValue={agreement?.work_location} />
        <FormField name="probation_starts_on" label="Probation start" type="date" defaultValue={agreement?.probation_starts_on} />
        <FormField name="probation_ends_on" label="Probation end" type="date" defaultValue={agreement?.probation_ends_on} />
        <FormField name="notice_period_days" label="Notice period (days)" type="number" defaultValue={agreement?.notice_period_days} />
        <SelectField name="signatory_employee_id" label="Authorized signatory" value={text(agreement?.signatory_employee_id)} options={[["","Assign later"], ...detail.employees.map((item) => [text(item.id), `${text(item.first_name)} ${text(item.last_name)} · ${text(item.employee_number)}`] as [string,string])]} />
        <SelectField name="payment_frequency" label="Payment frequency" value={text(agreement?.payment_frequency || "monthly")} options={[["monthly","Monthly"],["weekly","Weekly"],["biweekly","Every two weeks"],["daily","Daily"],["milestone","Milestone / deliverable"]]} />
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-scope" fieldKey="scope_of_work" inputName="scope_of_work" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.scope_of_work)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-responsibilities" fieldKey="responsibilities" inputName="responsibilities" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.responsibilities)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-benefits" fieldKey="benefits" inputName="benefits" rows={2} templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={Array.isArray(agreement?.benefits) ? agreement.benefits.join("\n") : ""} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-payment" fieldKey="payment_terms" inputName="payment_terms" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.payment_terms)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-confidentiality" fieldKey="confidentiality_terms" inputName="confidentiality_terms" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.confidentiality_terms)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-ip" fieldKey="intellectual_property_terms" inputName="intellectual_property_terms" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.intellectual_property_terms)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-termination" fieldKey="termination_conditions" inputName="termination_conditions" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.termination_conditions)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-renewal" fieldKey="renewal_terms" inputName="renewal_terms" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.renewal_terms)} /></div>
        <div className="sm:col-span-2 lg:col-span-3"><ReusableClauseField id="edit-agreement-additional" fieldKey="special_terms" inputName="special_terms" templates={detail.clauseTemplates} canSaveTemplate={detail.canManageTemplates} defaultValue={text(agreement?.special_terms)} /></div>
        <label className="flex items-center gap-2 text-sm text-[var(--betanor-text)]"><input name="pension_eligible" type="checkbox" defaultChecked={agreement?.pension_eligible !== false} /> Eligible for private employee pension rules</label>
        <div className="flex flex-wrap items-end justify-end gap-2 sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save draft"}</Button></div>
      </form> : <div className="flex flex-wrap gap-2 border-t border-[var(--betanor-border)] p-4 sm:p-6">
        {status === "draft" ? <Button onClick={() => void contractAction("submit")} disabled={busy}>Submit for review</Button> : null}
        {status === "in_review" && detail.permissions.approve ? <Button onClick={() => void contractAction("approve")} disabled={busy}>Approve</Button> : null}
        {status === "approved" && detail.permissions.publish ? <Button onClick={() => void contractAction("publish")} disabled={busy}>Generate, publish & notify</Button> : null}
        {status === "signed" || status === "suspended" ? <Button onClick={() => void contractAction("activate")} disabled={busy}>Activate agreement</Button> : null}
        {status === "active" ? <><Button variant="outline" onClick={() => setPendingAction("suspend")}>Suspend</Button><Button variant="outline" onClick={() => setPendingAction("renew")}>Create renewal</Button><Button variant="outline" onClick={() => setPendingAction("complete")}>Mark completed</Button><Button variant="outline" onClick={() => setPendingAction("terminate")}>Terminate</Button></> : null}
        {["draft","in_review","approved","published","cancelled","completed","terminated","renewed","expired"].includes(status) && detail.permissions.archive ? <Button variant="outline" onClick={() => setPendingAction("archive")}>Archive</Button> : null}
        {status === "draft" && detail.canManage ? <Button variant="ghost" onClick={() => setPendingAction("delete")}>Delete draft</Button> : null}
        {status === "published" ? <section className="w-full basis-full space-y-4 border-t border-[var(--betanor-border)] pt-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start"><div><h3 className="font-semibold text-[var(--betanor-navy)]">Employee acceptance and company execution</h3><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Email the employee a one-time review link and branded PDF. After the employee accepts, an authorized company signer or approver can complete the agreement. Finalized PDFs are immutable.</p></div><Badge tone={text(detail.signingRequest?.status)==="completed"?"success":text(detail.signingRequest?.status)==="employee_signed"||text(detail.signingRequest?.status)==="finalizing"?"warning":"info"}>{pretty(text(detail.signingRequest?.status)||"not sent")}</Badge></div>
          {detail.signingRequest?.employee_email ? <p className="text-sm text-[var(--betanor-muted)]">Employee: <span className="font-semibold text-[var(--betanor-text)]">{text(detail.signingRequest.employee_email)}</span>{detail.signingRequest.sent_at ? ` · Sent ${new Date(text(detail.signingRequest.sent_at)).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}` : ""}{detail.signingRequest.expires_at ? ` · Expires ${new Date(text(detail.signingRequest.expires_at)).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}` : ""}</p> : null}
          {detail.permissions.inviteSignature && !["employee_signed","finalizing","completed"].includes(text(detail.signingRequest?.status)) ? <Button disabled={busy} onClick={() => void sendForEmployeeAcceptance()}>{["pending","sending"].includes(text(detail.signingRequest?.status))?"Resend signing link":"Email agreement to employee"}</Button> : null}
          {detail.signingRequest?.status==="failed" ? <p className="text-sm text-rose-700">Email delivery did not complete. Check the connected mailbox, then resend the link.</p> : null}
          {["employee_signed","finalizing"].includes(text(detail.signingRequest?.status)) ? <div className="grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><p className="font-semibold text-emerald-950">Employee acceptance recorded</p><p className="mt-1 text-sm text-emerald-900">{text(detail.signingRequest.employee_typed_name)} · {new Date(text(detail.signingRequest.employee_signed_at)).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })} East Africa Time</p></div>
            {(detail.permissions.finalizeSign||detail.permissions.finalizeApprove) ? <><label className="block text-xs font-semibold text-[var(--betanor-muted)]">Your full name as shown in your Betanor profile<input value={companyName} onChange={(event)=>setCompanyName(event.target.value)} autoComplete="name" className={`${field} mt-1`} /></label><label className="flex items-start gap-2 pt-5 text-sm leading-5 text-[var(--betanor-text)]"><input type="checkbox" checked={companyConsent} onChange={(event)=>setCompanyConsent(event.target.checked)} className="mt-0.5" />I confirm that I am authorized to execute or approve this employment agreement for Betanor.</label><div className="flex flex-wrap gap-2 sm:col-span-2">{detail.permissions.finalizeSign ? <Button disabled={busy||!companyName.trim()||!companyConsent} onClick={()=>void executeAgreement("sign")}>{busy?"Finalizing…":"CEO / authorized signer: sign & finalize"}</Button> : null}{detail.permissions.finalizeApprove ? <Button variant="outline" disabled={busy||!companyName.trim()||!companyConsent} onClick={()=>void executeAgreement("approve")}>{busy?"Finalizing…":"Authorized approver: approve & finalize"}</Button> : null}</div></> : <p className="text-sm text-[var(--betanor-muted)]">The agreement is ready for a user with company sign or approval permission.</p>}
          </div> : null}
          {detail.permissions.inviteSignature && ["pending","sending"].includes(text(detail.signingRequest?.status)) ? <p className="text-xs text-[var(--betanor-muted)]">The employee can review and accept from the email link without a username or password. The secure link is single-use and expires after seven days.</p> : null}
        </section> : null}
      </div>}</details></Card> : null}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{[["Agreement date",text(agreement?.contract_date)],["Term",`${text(agreement?.starts_on)} → ${text(agreement?.ends_on) || "Ongoing"}`],["Arrangement",pretty(agreement?.work_arrangement)],["Weekly hours",`${text(agreement?.weekly_hours)} hours`]].map(([title,value]) => <Card key={title} className="p-4"><p className="text-xs font-medium text-[var(--betanor-muted)]">{title}</p><p className="mt-1 text-sm font-semibold capitalize text-[var(--betanor-navy)]">{value}</p></Card>)}</section>
      <Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">People and organization</h2><dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[["Employee",employeeName],["Employee ID",text(detail.employee?.employee_number)],["Email",text(detail.employee?.work_email)],["Department",text(detail.employee?.department_name)],["Position",text(detail.employee?.position_title)],["Reporting manager",text(detail.employee?.manager_name) || "Not assigned"]].map(([key,value]) => <div key={key}><dt className="text-xs text-[var(--betanor-muted)]">{key}</dt><dd className="mt-1 text-sm font-medium text-[var(--betanor-text)]">{value || "—"}</dd></div>)}</dl></Card>
      <Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Scope and responsibilities</h2><div className="mt-4 grid gap-4 md:grid-cols-2"><article><h3 className="text-sm font-semibold">Scope of work</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-muted)]">{text(agreement?.scope_of_work) || "Not added yet."}</p></article><article><h3 className="text-sm font-semibold">Responsibilities</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-muted)]">{text(agreement?.responsibilities) || "Not added yet."}</p></article></div></Card>
      {pendingAction ? <div role="dialog" aria-modal="true" aria-labelledby="contract-action-title" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"><h2 id="contract-action-title" className="text-lg font-semibold text-[var(--betanor-navy)]">{pendingAction === "delete" ? "Delete draft agreement?" : `${pretty(pendingAction)} agreement`}</h2><p className="mt-2 text-sm leading-6 text-[var(--betanor-muted)]">{pendingAction === "delete" ? "This removes only the unsent draft. Signed or historical agreements cannot be deleted." : pendingAction === "renew" ? "A new linked draft will be created. The signed agreement remains preserved." : "This action is recorded in the agreement history."}</p>{!["delete","renew","archive","complete"].includes(pendingAction) ? <label className="mt-4 block text-xs font-semibold text-[var(--betanor-muted)]">Reason<input value={reason} onChange={(event) => setReason(event.target.value)} required className={`${field} mt-1`} /></label> : null}<div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setPendingAction("")}>Cancel</Button><Button variant={pendingAction === "delete" || pendingAction === "terminate" ? "danger" : "primary"} disabled={busy || (["suspend","terminate"].includes(pendingAction) && !reason.trim())} onClick={() => pendingAction === "delete" ? void deleteDraft() : void contractAction(pendingAction)}>{busy ? "Working…" : "Confirm"}</Button></div></div></div> : null}
    </div> : null}

    {tab === "compensation" ? <div className="space-y-4"><Card className={panel}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Compensation history</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Approved changes are effective-dated. Historical salary terms are preserved and flow into draft payroll periods.</p></div><Badge tone="info">Base: {detail.permissions.compensationRead ? etb(agreement?.salary_amount) : "Protected"}</Badge></div>{detail.permissions.compensation ? <form onSubmit={(event) => void createRelated(event, "compensation")} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><FormField name="label" label="Component name" required /><FormField name="component_code" label="Component code" required /><FormField name="amount" label="Amount (ETB)" type="number" required /><SelectField name="frequency" label="Frequency" value="monthly" options={[["monthly","Monthly"],["annual","Annual"],["one_time","One time"],["per_unit","Per unit"]]} /><FormField name="effective_from" label="Effective from" type="date" defaultValue={dateToday()} required /><FormField name="effective_to" label="Effective to" type="date" /><label className="flex items-center gap-2 text-sm"><input name="taxable" type="checkbox" defaultChecked /> Taxable</label><label className="flex items-center gap-2 text-sm"><input name="pensionable" type="checkbox" /> Pensionable</label><div className="sm:col-span-2 lg:col-span-4"><FormField name="notes" label="Notes" /></div><div className="sm:col-span-2 lg:col-span-4 flex justify-end"><Button disabled={busy}>Add compensation draft</Button></div></form> : null}</Card><Card className="overflow-hidden"><div className="divide-y divide-[var(--betanor-border)]">{detail.compensation.length ? detail.compensation.map((row) => <div key={text(row.id)} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><p className="font-semibold text-[var(--betanor-navy)]">{detail.permissions.compensationRead ? `${text(row.label)} · ${etb(row.amount)} / ${text(row.frequency)}` : "Compensation item"}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{text(row.effective_from)}{row.effective_to ? ` → ${text(row.effective_to)}` : " → ongoing"}{detail.permissions.compensationRead ? ` · ${row.taxable ? "taxable" : "not taxable"} · ${row.pensionable ? "pensionable" : "not pensionable"}` : ""}</p><Badge tone={row.status === "approved" ? "success" : "warning"}>{pretty(row.status)}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => setViewingRecord({kind:"compensation",row:detail.permissions.compensationRead?row:{...row,amount:"Protected by compensation permissions"}})}>View</Button>{row.status === "draft" && detail.permissions.compensation ? <><Button size="sm" variant="outline" onClick={() => setEditingRecord({kind:"compensation",row})}>Edit</Button><Button size="sm" onClick={() => void rowAction("compensation",text(row.id),"approve")}>Approve</Button><Button size="sm" variant="ghost" onClick={() => void deleteRow("compensation",row)}>Delete</Button></> : null}</div></div>) : <p className="p-6 text-sm text-[var(--betanor-muted)]">No compensation components are recorded.</p>}</div></Card></div> : null}

    {tab === "commissions" ? <div className="space-y-4"><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Commission plans and earnings</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Commission is held for verification, approved before payroll, then marked paid with the published pay cycle.</p>{detail.permissions.commission ? <div className="mt-4 grid gap-5 lg:grid-cols-2"><form onSubmit={(event) => void createRelated(event,"commission_rule")} className="grid gap-3 sm:grid-cols-2"><FormField name="name" label="Commission rule" required /><SelectField name="basis" label="Basis" value="collected_payment" options={[["successful_sales","Successful sales"],["accepted_quotation","Accepted quotation"],["awarded_tender","Awarded tender"],["collected_payment","Collected customer payment"],["revenue","Revenue"],["gross_margin","Gross profit"],["completed_assignment","Completed assignment"],["fixed_amount","Fixed amount"],["other","Other"]]} /><FormField name="rate" label="Rate / fixed amount" type="number" required /><SelectField name="payment_schedule" label="Payment schedule" value="monthly" options={[["monthly","Monthly"],["quarterly","Quarterly"],["on_collection","On collection"],["on_acceptance","On acceptance"],["one_time","One time"]]} /><FormField name="effective_from" label="Effective from" type="date" defaultValue={dateToday()} required /><FormField name="maximum_amount" label="Maximum amount (optional)" type="number" /><div className="sm:col-span-2"><Button size="sm">Add commission rule</Button></div></form><form onSubmit={(event) => void createRelated(event,"commission")} className="grid gap-3 sm:grid-cols-2"><FormField name="description" label="Earning description" required /><FormField name="source_reference" label="Source reference" /><FormField name="basis_amount" label="Verified basis amount" type="number" /><FormField name="amount" label="Commission amount" type="number" required /><FormField name="earned_on" label="Earned date" type="date" defaultValue={dateToday()} required /><div className="sm:col-span-2"><Button size="sm" variant="outline">Record commission for verification</Button></div></form></div> : null}{detail.permissions.commission ? <div className="mt-5 border-t border-[var(--betanor-border)] pt-4"><h3 className="text-sm font-semibold text-[var(--betanor-navy)]">Commission rules</h3><div className="mt-2 divide-y divide-[var(--betanor-border)]">{detail.commissionRules.length ? detail.commissionRules.map((row)=><div key={text(row.id)} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"><div><p className="font-semibold text-sm">{text(row.name)} · {pretty(row.basis)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{text(row.rate)} · {pretty(row.payment_schedule)} · {text(row.effective_from)} {text(row.effective_to) ? "to "+text(row.effective_to) : "onward"}</p><Badge tone={row.status==="active"?"success":row.status==="archived"?"warning":"info"}>{pretty(row.status)}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={()=>setViewingRecord({kind:"commission_rule",row})}>View</Button>{row.status==="draft"?<><Button size="sm" variant="outline" onClick={()=>setEditingRecord({kind:"commission_rule",row})}>Edit</Button><Button size="sm" variant="ghost" onClick={()=>void deleteRow("commission_rule",row)}>Delete</Button></>:null}{["draft","inactive"].includes(text(row.status))?<Button size="sm" onClick={()=>void rowAction("commission_rule",text(row.id),"activate")}>Activate</Button>:null}{row.status==="active"?<Button size="sm" variant="outline" onClick={()=>void rowAction("commission_rule",text(row.id),"deactivate")}>Deactivate</Button>:null}{["draft","inactive"].includes(text(row.status))?<Button size="sm" variant="ghost" onClick={()=>void rowAction("commission_rule",text(row.id),"archive")}>Archive</Button>:null}</div></div>):<p className="py-4 text-sm text-[var(--betanor-muted)]">No commission rules have been configured.</p>}</div></div>:null}</Card><Card className="overflow-hidden"><div className="divide-y divide-[var(--betanor-border)]">{detail.commissions.length ? detail.commissions.map((row) => <div key={text(row.id)} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><p className="font-semibold text-[var(--betanor-navy)]">{text(row.description)} · {etb(row.amount)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{text(row.earned_on)} · Basis {etb(row.basis_amount)}{row.source_reference ? ` · ${text(row.source_reference)}` : ""}</p><Badge tone={row.status === "paid" ? "success" : row.status === "approved" ? "info" : "warning"}>{pretty(row.status)}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => setViewingRecord({kind:"commission",row})}>View</Button>{row.status === "pending" && detail.permissions.commission ? <><Button size="sm" variant="outline" onClick={() => setEditingRecord({kind:"commission",row})}>Edit</Button><Button size="sm" onClick={() => void rowAction("commission",text(row.id),"approve")}>Approve</Button><Button size="sm" variant="outline" onClick={() => void rowAction("commission",text(row.id),"reject")}>Reject</Button><Button size="sm" variant="ghost" onClick={() => void deleteRow("commission",row)}>Delete</Button></> : null}</div></div>) : <p className="p-6 text-sm text-[var(--betanor-muted)]">No commission earnings are recorded.</p>}</div></Card></div> : null}

    {tab === "deliverables" ? <div className="space-y-4"><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Contract scope and deliverables</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Approved deliverables create an assigned task in the existing Tasks and My Work system.</p>{detail.permissions.deliverables && ["signed","active","expiring","suspended"].includes(status) ? <form onSubmit={(event) => void createRelated(event,"deliverable")} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><FormField name="title" label="Deliverable" required /><FormField name="starts_on" label="Start date" type="date" /><FormField name="due_on" label="Due date" type="date" /><FormField name="expected_output" label="Expected output" textarea /><FormField name="acceptance_criteria" label="Acceptance criteria" textarea /><FormField name="weight" label="Contribution weight (%)" type="number" /><FormField name="payment_amount" label="Payment amount" type="number" /><div className="flex items-end"><Button disabled={busy}>Create linked task</Button></div></form> : null}</Card><div className="grid gap-3">{detail.deliverables.length ? detail.deliverables.map((row) => <Card key={text(row.id)} className="p-4 sm:p-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-[var(--betanor-navy)]">{text(row.title)}</h3><Badge tone={row.status === "accepted" || row.status === "completed" ? "success" : row.status === "blocked" ? "warning" : "info"}>{pretty(row.status)}</Badge></div><p className="mt-1 text-sm text-[var(--betanor-muted)]">Due {text(row.due_on) || "not scheduled"} · {text(row.completion_percentage || 0)}% complete{row.weight ? ` · ${text(row.weight)}% weight` : ""}{row.payment_amount ? ` · ${etb(row.payment_amount)}` : ""}</p><p className="mt-2 text-sm">{text(row.expected_output || row.description)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Acceptance: {text(row.acceptance_criteria) || "Not defined"}</p>{row.task_id ? <Link href={`/workspace/tasks?task=${text(row.task_id)}`} className="mt-2 inline-block text-xs font-semibold text-[var(--betanor-blue)] hover:underline">Open linked task →</Link> : null}</div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => setViewingRecord({kind:"deliverable",row})}>View</Button>{detail.permissions.deliverables && ["submitted","under_review"].includes(text(row.status)) ? <>{row.status==="submitted"?<Button size="sm" variant="outline" onClick={() => void rowAction("deliverable",text(row.id),"review")}>Review</Button>:null}<Button size="sm" onClick={() => void rowAction("deliverable",text(row.id),"accept")}>Accept</Button><Button size="sm" variant="outline" onClick={() => void rowAction("deliverable",text(row.id),"revise")}>Request revision</Button></> : null}{detail.permissions.deliverables && row.status === "not_started" ? <><Button size="sm" variant="outline" onClick={() => setEditingRecord({kind:"deliverable",row})}>Edit</Button><Button size="sm" variant="ghost" onClick={() => void deleteRow("deliverable",row)}>Delete</Button></> : null}{!detail.permissions.deliverables && ["not_started","in_progress","revision_required"].includes(text(row.status)) ? <><Button size="sm" onClick={() => void rowAction("deliverable",text(row.id),"start")}>Start / update</Button><Button size="sm" variant="outline" onClick={() => void rowAction("deliverable",text(row.id),"submit")}>Submit</Button></> : null}</div></div></Card>) : <Card className="p-6 text-sm text-[var(--betanor-muted)]">No contractual deliverables have been assigned yet.</Card>}</div></div> : null}

    {tab === "performance" ? <div className="space-y-4"><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Objective performance reviews</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Weighted criteria use recorded targets and actual results. Performance scores do not automatically reduce contractual pay.</p>{detail.permissions.performance ? <PerformanceReviewForm busy={busy} kpis={detail.kpis} deliverables={detail.deliverables} onSubmit={(event) => void createRelated(event,"review")} /> : null}</Card><Card className="overflow-hidden"><div className="divide-y divide-[var(--betanor-border)]">{detail.reviews.length ? detail.reviews.map((row) => <div key={text(row.id)} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><p className="font-semibold text-[var(--betanor-navy)]">{text(row.period_start)} → {text(row.period_end)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{row.weighted_score == null ? "Score pending" : `Weighted score ${text(row.weighted_score)}%`} · next review {text(row.next_review_on) || "not set"}</p><Badge tone={row.status === "approved" || row.status === "acknowledged" ? "success" : "info"}>{pretty(row.status)}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => setViewingRecord({kind:"review",row})}>View</Button>{row.status === "draft" && detail.permissions.performance ? <><Button size="sm" variant="outline" onClick={() => setEditingRecord({kind:"review",row})}>Edit</Button><Button size="sm" onClick={() => void rowAction("review",text(row.id),"submit")}>Submit review</Button><Button size="sm" variant="ghost" onClick={() => void deleteRow("review",row)}>Delete</Button></> : null}{row.status === "submitted" && detail.permissions.performance ? <Button size="sm" onClick={() => void rowAction("review",text(row.id),"approve")}>Approve</Button> : null}{row.status === "approved" && detail.isOwner ? <Button size="sm" variant="outline" onClick={() => void rowAction("review",text(row.id),"acknowledge")}>Acknowledge</Button> : null}</div></div>) : <p className="p-6 text-sm text-[var(--betanor-muted)]">No performance reviews are recorded.</p>}</div></Card></div> : null}

    {tab === "amendments" ? <div className="space-y-4"><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Controlled amendments</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">An amendment creates a linked replacement agreement draft after approval. It never overwrites the signed agreement.</p>{detail.canManage ? <form onSubmit={(event) => void createRelated(event,"amendment")} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><SelectField name="amendment_type" label="Amendment type" value="compensation" options={[["compensation","Compensation"],["role","Position / role"],["department","Department"],["scope","Scope of work"],["schedule","Work schedule"],["benefits","Benefits"],["term","Contract term"],["other","Other"]]} /><FormField name="effective_on" label="Effective date" type="date" defaultValue={dateToday()} required /><FormField name="reason" label="Reason" required /><FormField name="proposed_changes" label="Changes (JSON fields)" textarea defaultValue={'{"salary_amount":"0"}'} /><div className="sm:col-span-2 lg:col-span-4 flex justify-end"><Button>Create amendment draft</Button></div></form> : null}</Card><Card className="overflow-hidden"><div className="divide-y divide-[var(--betanor-border)]">{detail.amendments.length ? detail.amendments.map((row) => <div key={text(row.id)} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><p className="font-semibold text-[var(--betanor-navy)]">{text(row.amendment_number)} · {pretty(row.amendment_type)}</p><p className="mt-1 text-sm">{text(row.reason)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Effective {text(row.effective_on)}</p><Badge tone={row.status === "applied" || row.status === "signed" ? "success" : row.status === "rejected" ? "warning" : "info"}>{pretty(row.status)}</Badge></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => setViewingRecord({kind:"amendment",row})}>View</Button>{row.status === "draft" && detail.canManage ? <><Button size="sm" variant="outline" onClick={() => setEditingRecord({kind:"amendment",row})}>Edit</Button><Button size="sm" onClick={() => void rowAction("amendment",text(row.id),"submit")}>Submit</Button><Button size="sm" variant="ghost" onClick={() => void deleteRow("amendment",row)}>Delete</Button></> : null}{row.status === "submitted" && detail.permissions.approve ? <Button size="sm" onClick={() => void rowAction("amendment",text(row.id),"approve")}>Approve</Button> : null}{row.status === "approved" && detail.canManage ? <Button size="sm" onClick={() => void rowAction("amendment",text(row.id),"apply")}>Apply as new draft</Button> : null}</div></div>) : <p className="p-6 text-sm text-[var(--betanor-muted)]">No amendments have been created.</p>}</div></Card></div> : null}

    {tab === "history" ? <div className="space-y-4"><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Agreement versions</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Signed agreements are frozen. Version hashes support integrity checks and are not digital signatures.</p>{detail.versions.length ? <ol className="mt-4 space-y-3">{detail.versions.map((row) => <li key={text(row.id)} className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--betanor-border)] p-3 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold">Version {text(row.version_number)} · {pretty(row.event_type)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{new Date(text(row.created_at)).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa" })}</p></div><div className="flex flex-wrap items-center gap-2"><code className="max-w-full overflow-hidden text-ellipsis text-xs text-[var(--betanor-muted)]">SHA-256 {text(row.content_hash)}</code><Button size="sm" variant="outline" onClick={() => void viewVersion(text(row.id))}>View snapshot</Button></div></li>)}</ol> : <p className="mt-4 text-sm text-[var(--betanor-muted)]">No historical versions are available.</p>}</Card><Card className={panel}><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Documents</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Published agreement documents are stored privately. A signatory can upload the signed PDF while recording the signature.</p><div className="mt-4 flex flex-wrap gap-2">{agreement?.generated_pdf_path ? <a href={`/api/employment-contracts/${agreementId}/documents/pdf`}><Button size="sm" variant="outline">Download official PDF</Button></a> : null}{agreement?.generated_docx_path ? <a href={`/api/employment-contracts/${agreementId}/documents/docx`}><Button size="sm" variant="outline">Download Word document</Button></a> : null}{agreement?.signed_document_path ? <a href={`/api/employment-contracts/${agreementId}/documents/signed`}><Button size="sm" variant="outline">Download signed copy</Button></a> : null}</div></Card></div> : null}
    {pendingDelete ? <div role="dialog" aria-modal="true" aria-labelledby="delete-record-title" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"><h2 id="delete-record-title" className="text-lg font-semibold text-[var(--betanor-navy)]">Delete this draft record?</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">{pretty(pendingDelete.kind)}: {text(pendingDelete.row.label || pendingDelete.row.name || pendingDelete.row.title || pendingDelete.row.description || pendingDelete.row.amendment_number) || "Selected record"}. Historical or approved records remain protected.</p><div className="mt-5 flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setPendingDelete(null)}>Cancel</Button><Button variant="danger" disabled={busy} onClick={() => void confirmDeleteRow()}>{busy ? "Deleting…" : "Delete draft"}</Button></div></div></div> : null}
    {editingRecord ? <RecordEditDialog record={editingRecord} busy={busy} onClose={() => setEditingRecord(null)} onSubmit={saveRecordEdit} kpis={detail.kpis} deliverables={detail.deliverables} /> : null}
    {viewingRecord ? <RecordViewDialog record={viewingRecord} onClose={() => setViewingRecord(null)} /> : null}
    {viewingVersion ? <ContractVersionDialog version={viewingVersion} onClose={() => setViewingVersion(null)} /> : null}
  </main>;
}
