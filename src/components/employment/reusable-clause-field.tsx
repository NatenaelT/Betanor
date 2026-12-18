"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EMPLOYMENT_CLAUSE_FIELDS, type EmploymentClauseFieldKey, type EmploymentClauseTemplate } from "@/lib/employment/clause-templates";

type Props = {
  fieldKey: EmploymentClauseFieldKey;
  inputName: string;
  id: string;
  label?: string;
  defaultValue?: string;
  templates: EmploymentClauseTemplate[];
  canSaveTemplate?: boolean;
  rows?: number;
};

const fieldClass = "min-h-10 w-full rounded-lg border border-[var(--betanor-field-border)] bg-white px-3 py-2 text-sm text-[var(--betanor-text)] outline-none focus:border-[var(--betanor-blue)] focus:ring-2 focus:ring-blue-100";

export function ReusableClauseField({ fieldKey, inputName, id, label, defaultValue = "", templates, canSaveTemplate = false, rows = 3 }: Props) {
  const [value, setValue] = useState(defaultValue);
  const [savedTemplates, setSavedTemplates] = useState(templates.filter((item) => item.field_key === fieldKey && item.is_active));
  const [showSave, setShowSave] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const field = EMPLOYMENT_CLAUSE_FIELDS.find((item) => item.key === fieldKey);

  async function saveTemplate() {
    setError("");
    if (!templateName.trim() || !value.trim()) {
      setError("Enter a name and clause text first.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/employment-clause-templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ field_key: fieldKey, name: templateName.trim(), content: value }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The clause template could not be saved.");
      setSavedTemplates((current) => [body.template as EmploymentClauseTemplate, ...current]);
      setTemplateName("");
      setShowSave(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The clause template could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="min-w-0">
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
      <label htmlFor={id} className="text-xs font-semibold text-[var(--betanor-muted)]">{label || field?.label}</label>
      {savedTemplates.length ? <select aria-label={`Use a saved ${label || field?.label} template`} defaultValue="" onChange={(event) => {
        const selected = savedTemplates.find((item) => item.id === event.target.value);
        if (selected) setValue(selected.content);
        event.currentTarget.value = "";
      }} className="min-h-8 max-w-full rounded-md border border-[var(--betanor-field-border)] bg-white px-2 text-xs text-[var(--betanor-navy)]">
        <option value="">Use saved template…</option>
        {savedTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select> : null}
    </div>
    <textarea id={id} name={inputName} rows={rows} value={value} onChange={(event) => setValue(event.target.value)} className={`${fieldClass} min-h-24`} />
    {field && "hint" in field ? <p className="mt-1 text-xs text-[var(--betanor-muted)]">{field.hint}</p> : null}
    {canSaveTemplate ? <div className="mt-1.5">
      {!showSave ? <button type="button" onClick={() => { setShowSave(true); setError(""); }} className="text-xs font-semibold text-[var(--betanor-blue)] hover:underline">Save this text as a reusable template</button> : <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
        <input aria-label="Reusable clause template name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Template name" maxLength={120} className={`${fieldClass} min-h-9 sm:max-w-xs`} />
        <Button type="button" size="sm" disabled={saving || !value.trim()} onClick={() => void saveTemplate()}>{saving ? "Saving…" : "Save template"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => { setShowSave(false); setTemplateName(""); setError(""); }}>Cancel</Button>
      </div>}
      {error ? <p role="alert" className="mt-1 text-xs text-rose-700">{error}</p> : null}
    </div> : null}
  </div>;
}
