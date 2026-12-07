"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAppDialog } from "@/components/ui/app-dialog-provider";

type RecordValue = Record<string, unknown>;
type Option = { id: string; label: string };
type Field = { key: string; label: string; type?: "text" | "textarea" | "date" | "number" | "time" | "datetime-local" | "select" | "checkbox"; required?: boolean; options?: "customers" | "projects" | "slas" | "employees"; max?: number };
const fields: Record<string, Field[]> = {
  contracts: [
    { key: "code", label: "Contract code", required: true, max: 60 }, { key: "title", label: "Contract title", required: true, max: 180 },
    { key: "customer_id", label: "Customer", type: "select", options: "customers", required: true }, { key: "project_id", label: "Project", type: "select", options: "projects" },
    { key: "sla_id", label: "SLA policy", type: "select", options: "slas" }, { key: "service_scope", label: "Services included · one per line", type: "textarea" },
    { key: "status", label: "Status", type: "select", required: true, options: undefined }, { key: "starts_on", label: "Starts on", type: "date" }, { key: "ends_on", label: "Ends on", type: "date" },
    { key: "remote_support", label: "Remote support included", type: "checkbox" }, { key: "onsite_support", label: "On-site support included", type: "checkbox" },
  ],
  assets: [
    { key: "asset_tag", label: "Asset tag", required: true, max: 80 }, { key: "asset_type", label: "Asset type", required: true, max: 100 },
    { key: "customer_id", label: "Customer", type: "select", options: "customers", required: true }, { key: "project_id", label: "Project", type: "select", options: "projects" },
    { key: "brand", label: "Brand", max: 100 }, { key: "model", label: "Model", max: 100 }, { key: "serial_number", label: "Serial number", max: 120 },
    { key: "operating_system", label: "Operating system", max: 100 }, { key: "location", label: "Location", max: 180 }, { key: "installed_on", label: "Installed on", type: "date" },
    { key: "status", label: "Status", type: "select" }, { key: "notes", label: "Notes", type: "textarea" },
  ],
  schedule: [
    { key: "title", label: "Visit title", required: true, max: 180 }, { key: "customer_id", label: "Customer", type: "select", options: "customers", required: true },
    { key: "project_id", label: "Project", type: "select", options: "projects" }, { key: "assigned_employee_id", label: "Assigned employee", type: "select", options: "employees" },
    { key: "scheduled_for", label: "Visit date and time", type: "datetime-local" }, { key: "weekday", label: "Recurring weekday (0 Sunday – 6 Saturday)", type: "number" },
    { key: "starts_at", label: "Starts at", type: "time" }, { key: "ends_at", label: "Ends at", type: "time" }, { key: "location", label: "Location", max: 180 },
    { key: "entry_type", label: "Visit type", required: true, max: 50 },
  ],
  lifecycle: [
    { key: "employee_name", label: "Employee name", required: true, max: 180 }, { key: "employee_email", label: "Employee email", max: 254 },
    { key: "customer_id", label: "Customer", type: "select", options: "customers", required: true }, { key: "project_id", label: "Project", type: "select", options: "projects" },
    { key: "lifecycle_type", label: "Process", type: "select", required: true }, { key: "status", label: "Status", type: "select", required: true }, { key: "due_on", label: "Due date", type: "date" },
    { key: "checklist", label: "Checklist · one item per line", type: "textarea" },
  ],
  sla: [
    { key: "name", label: "Policy name", required: true, max: 100 }, { key: "first_response_minutes", label: "First response target (minutes)", type: "number", required: true },
    { key: "resolution_minutes", label: "Resolution target (minutes)", type: "number", required: true }, { key: "support_hours", label: "Support hours · JSON object", type: "textarea" },
    { key: "is_active", label: "Active", type: "checkbox" },
  ],
};
const choiceOptions: Record<string, Array<{ value: string; label: string }>> = {
  contracts: ["draft", "active", "suspended", "expired", "closed"].map((value) => ({ value, label: value.replaceAll("_", " ") })),
  assets: ["active", "repair", "retired", "lost"].map((value) => ({ value, label: value.replaceAll("_", " ") })),
  lifecycle_type: [{ value: "onboarding", label: "Onboarding" }, { value: "offboarding", label: "Offboarding" }],
  lifecycle_status: ["pending", "in_progress", "completed", "cancelled"].map((value) => ({ value, label: value.replaceAll("_", " ") })),
};
const labels: Record<string, string> = { contracts: "Support contract", assets: "Support asset", schedule: "Scheduled visit", lifecycle: "Lifecycle record", sla: "SLA policy" };
const inputClass = "min-h-10 w-full rounded-lg border border-[var(--betanor-field-border)] bg-white px-3 py-2 text-sm text-[var(--betanor-field-text)]";
const actionClass = "inline-flex min-h-9 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2";

function initialValues(section: string, record?: RecordValue): RecordValue {
  const value: RecordValue = { ...(record ?? {}) };
  for (const field of fields[section] ?? []) {
    if (field.key === "service_scope" || field.key === "checklist") value[field.key] = Array.isArray(value[field.key]) ? (value[field.key] as string[]).join("\n") : "";
    if (field.key === "support_hours") value[field.key] = value[field.key] && typeof value[field.key] === "object" ? JSON.stringify(value[field.key], null, 2) : "{}";
    if (field.type === "checkbox") value[field.key] = value[field.key] == null ? section === "contracts" || section === "sla" : Boolean(value[field.key]);
    if (field.key === "scheduled_for" && typeof value[field.key] === "string") value[field.key] = new Date(value[field.key] as string).toISOString().slice(0, 16);
  }
  return value;
}

function displayValue(value: unknown) {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value).replaceAll("_", " ");
}

export function SupportRecordManager({ section, record, customers, projects, slas, employees, canManage, canAssignEmployees = false, onChanged }: {
  section: string; record?: RecordValue; customers: Option[]; projects: Option[]; slas: Option[]; employees: Option[]; canManage: boolean; canAssignEmployees?: boolean; onChanged?: () => void;
}) {
  const router = useRouter();
  const { confirm } = useAppDialog();
  const [mode, setMode] = useState<"closed" | "view" | "edit" | "create">("closed");
  const [values, setValues] = useState<RecordValue>(() => initialValues(section, record));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recordFields = (fields[section] ?? []).filter((field) => field.key !== "assigned_employee_id" || canAssignEmployees);
  if (!recordFields.length) return null;
  const canCreateRecord = section === "sla" || customers.length > 0;

  function open(next: "view" | "edit" | "create") {
    setValues(initialValues(section, record));
    setError("");
    setMode(next);
  }
  function relationOptions(kind: Field["options"]) {
    if (kind === "customers") return customers;
    if (kind === "projects") return projects;
    if (kind === "slas") return slas;
    if (kind === "employees") return employees;
    return [];
  }
  function choices(field: Field) {
    if (section === "contracts" && field.key === "status") return choiceOptions.contracts;
    if (section === "assets" && field.key === "status") return choiceOptions.assets;
    if (section === "lifecycle" && field.key === "lifecycle_type") return choiceOptions.lifecycle_type;
    if (section === "lifecycle" && field.key === "status") return choiceOptions.lifecycle_status;
    return [];
  }
  function updateField(key: string, value: string | boolean) { setValues((current) => ({ ...current, [key]: value })); }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const recordValues = { ...values };
    for (const field of recordFields) {
      if (field.type === "checkbox") recordValues[field.key] = Boolean(values[field.key]);
      if (field.key === "service_scope" || field.key === "checklist") recordValues[field.key] = String(values[field.key] ?? "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    }
    try {
      const response = await fetch("/api/support/records", {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, id: record?.id, record: recordValues }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `The ${labels[section]?.toLowerCase() ?? "record"} could not be saved.`);
      setMode("closed"); onChanged?.(); router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The record could not be saved.");
    } finally { setBusy(false); }
  }

  async function archive() {
    const label = labels[section]?.toLowerCase() ?? "record";
    const description = section === "schedule"
      ? "A future appointment or recurring rule will be removed. Past and completed visits are preserved."
      : "This record will be retained in the register with an inactive, closed, retired, or cancelled status.";
    if (!await confirm({ title: section === "schedule" ? "Delete scheduled visit?" : `Archive ${label}?`, description, confirmLabel: section === "schedule" ? "Delete visit" : "Archive record", destructive: true })) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/support/records", {
        method: section === "schedule" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, id: record?.id, action: "archive" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `The ${label} could not be updated.`);
      setMode("closed"); onChanged?.(); router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `The ${label} could not be updated.`);
    } finally { setBusy(false); }
  }

  return <>
    {record ? <div className="flex flex-wrap gap-2">
      <button type="button" className={`${actionClass} border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100`} onClick={() => open("view")}>◉ View</button>
      {canManage ? <button type="button" className={`${actionClass} border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100`} onClick={() => open("edit")}>✎ Update</button> : null}
    </div> : canManage ? <div><button type="button" disabled={!canCreateRecord} title={canCreateRecord ? undefined : "Your role needs customer read access to create this record."} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--betanor-blue)] px-4 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50" onClick={() => open("create")}>＋ Add {labels[section]?.toLowerCase() ?? "record"}</button>{!canCreateRecord ? <p className="mt-1 max-w-64 text-xs text-amber-800">Customer access is required to create this record.</p> : null}</div> : null}
    {mode !== "closed" ? <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-3 pt-[max(1rem,env(safe-area-inset-top))] sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMode("closed"); }}>
      <section role="dialog" aria-modal="true" aria-labelledby={`support-record-title-${section}`} className="my-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--betanor-border)] bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[var(--betanor-border)] bg-slate-50 px-5 py-4 sm:px-6">
          <div><p className="text-xs font-bold uppercase tracking-[.12em] text-[var(--betanor-blue)]">RTSL record</p><h2 id={`support-record-title-${section}`} className="mt-1 text-xl font-semibold text-[var(--betanor-navy)]">{mode === "create" ? `Add ${labels[section]?.toLowerCase()}` : mode === "edit" ? `Update ${labels[section]?.toLowerCase()}` : labels[section]}</h2></div>
          <button type="button" className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--betanor-border)] bg-white text-lg text-[var(--betanor-muted)] hover:bg-slate-100" aria-label="Close" onClick={() => setMode("closed")}>×</button>
        </header>
        {mode === "view" ? <div className="max-h-[70vh] overflow-auto p-5 sm:p-6"><dl className="grid gap-4 sm:grid-cols-2">{recordFields.map((field) => <div key={field.key} className={field.type === "textarea" ? "sm:col-span-2" : ""}><dt className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">{field.label}</dt><dd className="mt-1 break-words whitespace-pre-wrap text-sm text-[var(--betanor-text)]">{displayValue(record?.[field.key])}</dd></div>)}</dl>{error ? <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}<footer className="mt-6 flex flex-wrap justify-end gap-2 border-t pt-4">{canManage ? <><button type="button" className={`${actionClass} border-blue-200 bg-blue-50 text-blue-800`} onClick={() => open("edit")}>✎ Update</button><button type="button" disabled={busy} className={`${actionClass} border-rose-200 bg-rose-50 text-rose-800 disabled:opacity-50`} onClick={() => void archive()}>{section === "schedule" ? "⌫ Delete future visit or recurring rule" : "▣ Archive"}</button></> : null}</footer></div> : <form onSubmit={(event) => void save(event)} className="p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">{recordFields.map((field) => {
            const selected = String(values[field.key] ?? "");
            if (field.type === "checkbox") return <label key={field.key} className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-medium text-[var(--betanor-navy)]"><input type="checkbox" checked={Boolean(values[field.key])} onChange={(event) => updateField(field.key, event.target.checked)} />{field.label}</label>;
            if (field.type === "select" || field.options) {
              const options = relationOptions(field.options);
              const items = options.length ? options.map((option) => ({ value: option.id, label: option.label })) : choices(field);
              if (selected && !items.some((option) => option.value === selected)) items.push({ value: selected, label: "Existing linked record · unchanged" });
              return <label key={field.key} className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">{field.label}<select required={field.required} value={selected} onChange={(event) => updateField(field.key, event.target.value)} className={inputClass}><option value="">Select…</option>{items.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
            }
            if (field.type === "textarea") return <label key={field.key} className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)] sm:col-span-2">{field.label}<textarea required={field.required} value={selected} onChange={(event) => updateField(field.key, event.target.value)} rows={field.key === "support_hours" ? 5 : 3} className={inputClass} /></label>;
            return <label key={field.key} className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">{field.label}<input required={field.required} maxLength={field.max} min={field.type === "number" ? field.key === "weekday" ? 0 : 1 : undefined} max={field.key === "weekday" ? 6 : undefined} type={field.type ?? "text"} value={selected} onChange={(event) => updateField(field.key, event.target.value)} className={inputClass} /></label>;
          })}</div>
          {error ? <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
          <footer className="mt-6 flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end"><button type="button" className={`${actionClass} border-[var(--betanor-border)] bg-white text-[var(--betanor-navy)]`} onClick={() => setMode("closed")}>Cancel</button><button type="submit" disabled={busy} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--betanor-blue)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : mode === "create" ? "Create record" : "Save changes"}</button></footer>
        </form>}
      </section>
    </div> : null}
  </>;
}
