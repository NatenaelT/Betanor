"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Settings = {
  contract_expiry_days: number[];
  probation_end_days: number[];
  deliverable_due_days: number[];
  review_due_days: number[];
};

const labels: Array<[keyof Settings, string]> = [
  ["contract_expiry_days", "Agreement expiry (days before)"],
  ["probation_end_days", "Probation end (days before)"],
  ["deliverable_due_days", "Deliverable due (days before)"],
  ["review_due_days", "Review due (days before)"],
];
const defaults: Settings = { contract_expiry_days: [30, 14, 7, 1], probation_end_days: [14, 7, 1], deliverable_due_days: [7, 3, 1], review_due_days: [14, 7, 1] };

export function EmploymentReminderSettings() {
  const [values, setValues] = useState<Record<keyof Settings, string>>({
    contract_expiry_days: defaults.contract_expiry_days.join(", "), probation_end_days: defaults.probation_end_days.join(", "),
    deliverable_due_days: defaults.deliverable_due_days.join(", "), review_due_days: defaults.review_due_days.join(", "),
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/employment/reminder-settings", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not load reminder settings.");
      if (active && body.settings) setValues(Object.fromEntries(labels.map(([key]) => [key, (body.settings[key] as number[]).join(", ")])) as Record<keyof Settings, string>);
    }).catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load reminder settings."); });
    return () => { active = false; };
  }, []);

  async function save() {
    setBusy(true);
    setNotice("");
    try {
      const payload = Object.fromEntries(labels.map(([key]) => [key, values[key].split(/[\s,;]+/).filter(Boolean).map(Number)]));
      const response = await fetch("/api/employment/reminder-settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Reminder settings could not be saved.");
      setValues(Object.fromEntries(labels.map(([key]) => [key, (body.settings[key] as number[]).join(", ")])) as Record<keyof Settings, string>);
      setNotice("Reminder settings saved.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Reminder settings could not be saved."); }
    finally { setBusy(false); }
  }

  return <Card className="p-4 sm:p-5">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Employment reminders</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Set whole-day offsets, separated by commas. The daily background job avoids duplicate notices.</p></div><Button size="sm" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save reminders"}</Button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">{labels.map(([key, label]) => <label key={key} className="text-xs font-semibold text-[var(--betanor-muted)]">{label}<input inputMode="numeric" value={values[key]} onChange={(event) => setValues((old) => ({ ...old, [key]: event.target.value }))} placeholder="30, 14, 7, 1" className="mt-1 min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-normal text-[var(--betanor-navy)]" /></label>)}</div>
    {notice ? <p role="status" className="mt-3 text-xs text-[var(--betanor-muted)]">{notice}</p> : null}
  </Card>;
}
