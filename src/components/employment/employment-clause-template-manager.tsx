"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { EMPLOYMENT_CLAUSE_FIELDS, type EmploymentClauseFieldKey, type EmploymentClauseTemplate } from "@/lib/employment/clause-templates";

type Draft = { id?: string; field_key: EmploymentClauseFieldKey; name: string; content: string; is_active: boolean };
const control = "min-h-10 w-full rounded-lg border border-[var(--betanor-field-border)] bg-white px-3 py-2 text-sm text-[var(--betanor-text)]";

export function EmploymentClauseTemplateManager({ templates: initial }: { templates: EmploymentClauseTemplate[] }) {
  const { confirm } = useAppDialog();
  const [templates, setTemplates] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [viewing, setViewing] = useState<EmploymentClauseTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function openNew(fieldKey: EmploymentClauseFieldKey = "scope_of_work") {
    setError("");
    setDraft({ field_key: fieldKey, name: "", content: "", is_active: true });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(draft.id ? `/api/employment-clause-templates/${draft.id}` : "/api/employment-clause-templates", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The clause template could not be saved.");
      const saved = body.template as EmploymentClauseTemplate;
      setTemplates((rows) => draft.id ? rows.map((row) => row.id === draft.id ? saved : row) : [saved, ...rows]);
      setDraft(null); setNotice(draft.id ? "Clause template updated." : "Clause template created.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The clause template could not be saved.");
    } finally { setBusy(false); }
  }

  async function remove(template: EmploymentClauseTemplate) {
    const approved = await confirm({ title: "Delete reusable clause?", description: `“${template.name}” will be removed from future agreement forms. Agreements already created keep their saved wording.`, confirmLabel: "Delete clause", destructive: true });
    if (!approved) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/employment-clause-templates/${template.id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The clause template could not be deleted.");
      setTemplates((rows) => rows.filter((row) => row.id !== template.id));
      setNotice("Clause template deleted.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The clause template could not be deleted."); }
    finally { setBusy(false); }
  }

  const count = templates.length;
  return <section id="clause-library" className="space-y-4">
    <Card className="flex min-w-0 flex-col justify-between gap-3 overflow-hidden p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="min-w-0"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Reusable clause library</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Betanor General Trading P.L.C. · Ethiopia. Five starting options are provided for each of the nine agreement fields, with wording subject to applicable Ethiopian law. Select and tailor a clause for each employee agreement, or add your own reusable wording.</p></div>
      <Button type="button" className="w-full shrink-0 sm:w-auto" onClick={() => openNew()}>Add clause template</Button>
    </Card>
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
    {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : null}
    <div className="grid gap-4 lg:grid-cols-2">
      {EMPLOYMENT_CLAUSE_FIELDS.map((field) => {
        const rows = templates.filter((item) => item.field_key === field.key);
        return <Card key={field.key} className="min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--betanor-border)] px-4 py-4">
            <div className="min-w-0"><h3 className="font-semibold text-[var(--betanor-navy)]">{field.label}</h3><p className="mt-1 text-xs text-[var(--betanor-muted)]">{rows.length} saved {rows.length === 1 ? "version" : "versions"}{field.key === "benefits" ? " · keep each benefit on its own line" : ""}</p></div>
            <Button type="button" size="sm" variant="outline" onClick={() => openNew(field.key)}>Add</Button>
          </div>
          {rows.length ? <div className="divide-y divide-[var(--betanor-border)]">{rows.map((template) => <div key={template.id} className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className="min-w-0 text-left" onClick={() => setViewing(template)}><span className="flex flex-wrap items-center gap-2 font-medium text-[var(--betanor-navy)]">{template.name}<span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${template.is_active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{template.is_active ? "Active" : "Inactive"}</span></span><span className="mt-1 block line-clamp-2 break-words text-xs leading-5 text-[var(--betanor-muted)]">{template.content}</span></button>
            <div className="flex shrink-0 flex-wrap gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => setViewing(template)}>View</Button><Button type="button" size="sm" variant="outline" onClick={() => { setError(""); setDraft({ ...template }); }}>Edit</Button><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove(template)}>Delete</Button></div>
          </div>)}</div> : <p className="px-4 py-5 text-sm text-[var(--betanor-muted)]">No saved versions for this field yet.</p>}
        </Card>;
      })}
    </div>
    {!count ? <p className="sr-only">No clause templates have been created yet.</p> : null}
    {draft ? <Modal title={draft.id ? "Edit clause template" : "New clause template"} onClose={() => !busy && setDraft(null)} className="max-w-2xl">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
        <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--betanor-muted)]">Agreement field</span><select value={draft.field_key} onChange={(event) => setDraft({ ...draft, field_key: event.target.value as EmploymentClauseFieldKey })} className={control}>{EMPLOYMENT_CLAUSE_FIELDS.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--betanor-muted)]">Template name</span><input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={120} required className={control} placeholder="e.g. Standard full-time terms" /></label>
        <label className="block"><span className="mb-1 block text-xs font-semibold text-[var(--betanor-muted)]">Clause text</span><textarea value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} maxLength={10000} rows={8} required className={control} />{draft.field_key === "benefits" ? <span className="mt-1 block text-xs text-[var(--betanor-muted)]">Enter one benefit or allowance per line.</span> : null}</label>
        <label className="flex items-center gap-2 text-sm text-[var(--betanor-text)]"><input type="checkbox" checked={draft.is_active} onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />Available in agreement forms</label>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--betanor-border)] pt-4"><Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : draft.id ? "Save changes" : "Create template"}</Button></div>
      </form>
    </Modal> : null}
    {viewing ? <Modal title={viewing.name} onClose={() => setViewing(null)} className="max-w-2xl"><div><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-blue)]">{EMPLOYMENT_CLAUSE_FIELDS.find((field) => field.key === viewing.field_key)?.label}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{viewing.is_active ? "Available in agreement forms" : "Inactive"}</p><div className="mt-4 max-h-[55dvh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--betanor-surface)] p-4 text-sm leading-6 text-[var(--betanor-text)]">{viewing.content}</div><div className="mt-5 flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => setViewing(null)}>Close</Button><Button type="button" onClick={() => { setDraft({ ...viewing }); setViewing(null); }}>Edit template</Button></div></div></Modal> : null}
  </section>;
}
