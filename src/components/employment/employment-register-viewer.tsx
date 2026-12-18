"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

type Row = Record<string, unknown>;
const hidden = new Set(["id","workspace_id","employee_id","contract_id","created_by","updated_by","approved_by","payslip_id","reviewer_id","task_id","project_id","kpi_id"]);
function label(value:string) { return value.replaceAll("_"," ").replace(/\b\w/g,(character)=>character.toUpperCase()); }
function display(value:unknown) { if(value===null||value===undefined||value==="")return "—";if(typeof value==="boolean")return value?"Yes":"No";if(typeof value==="object")return JSON.stringify(value,null,2);return String(value); }

export function EmploymentRegisterViewer({ kind, title, row }:{ kind:string; title:string; row:Row }) {
  const [open,setOpen]=useState(false);
  const fields=Object.entries(row).filter(([key])=>!hidden.has(key)&&!key.endsWith("_id")&&!key.startsWith("created_at")&&!key.startsWith("updated_at"));
  return <>
    <Button type="button" size="sm" variant="outline" onClick={()=>setOpen(true)} aria-label={`View ${kind}: ${title}`}>View</Button>
    {open?<div role="dialog" aria-modal="true" aria-labelledby="employment-register-view-title" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-3 sm:p-5"><section className="my-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-7"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-blue)]">{label(kind)}</p><h2 id="employment-register-view-title" className="mt-1 text-xl font-semibold text-[var(--betanor-navy)]">{title}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Read-only record details</p></div><button type="button" onClick={()=>setOpen(false)} aria-label="Close record details" className="rounded-lg px-2 py-1 text-xl text-[var(--betanor-muted)] hover:bg-slate-100">×</button></div><dl className="mt-5 grid gap-3 sm:grid-cols-2">{fields.map(([key,value])=><div key={key} className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs font-semibold text-[var(--betanor-muted)]">{label(key)}</dt><dd className="mt-1 break-words whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{display(value)}</dd></div>)}</dl><div className="mt-5 flex justify-end"><Button type="button" onClick={()=>setOpen(false)}>Close</Button></div></section></div>:null}
  </>;
}
