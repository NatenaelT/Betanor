"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { generateAiDocumentDocx } from "@/lib/documents/docx";

export type TenderOffer = {
  id: string;
  offer_type: "TECHNICAL" | "FINANCIAL";
  title: string;
  version: number;
  status: "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED";
  content: Record<string, unknown>;
  review_note?: string | null;
  reviewed_at?: string | null;
};
type Version = { id: string; offer_id: string; version: number; title: string; status: string; created_at: string };
type LineItem = { description: string; quantity: number; unit: string; unit_price: number; tax_rate: number };
const technicalTemplates = [
  { id: "blank", label: "Blank document", title: "Technical proposal", body: "" },
  { id: "standard", label: "Standard technical proposal", title: "Technical Proposal", body: "1. Executive Summary\n\n2. Understanding of the Requirement\n\n3. Technical Approach and Methodology\n\n4. Work Plan and Deliverables\n\n5. Project Team and Responsibilities\n\n6. Quality Assurance and Risk Management\n\n7. Compliance Statement\n" },
  { id: "implementation", label: "Implementation proposal", title: "Implementation Proposal", body: "1. Executive Summary\n\n2. Current State and Objectives\n\n3. Proposed Solution\n\n4. Implementation Phases and Milestones\n\n5. Staffing and Governance\n\n6. Testing, Handover, and Training\n\n7. Risks and Mitigations\n\n8. Compliance Statement\n" },
  { id: "managed_support", label: "Managed IT support", title: "Managed IT Support Proposal", body: "1. Service Overview\n\n2. Support Channels and Coverage\n\n3. Remote and On-Site Support Model\n\n4. Incident and Request Management\n\n5. Service Levels and Escalation\n\n6. Asset Lifecycle and Security\n\n7. Onboarding and Offboarding\n\n8. Reporting and Service Review\n\n9. Compliance Statement\n" },
] as const;

function asNumber(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function TenderOfferEditor({
  tenderId, type, offer, versions, canEdit, canReview, canViewFinancial, companyName, onManageDocuments,
}: {
  tenderId: string;
  type: "TECHNICAL" | "FINANCIAL";
  offer?: TenderOffer;
  versions: Version[];
  canEdit: boolean;
  canReview: boolean;
  canViewFinancial: boolean;
  companyName: string;
  onManageDocuments?: () => void;
}) {
  const { prompt, confirm } = useAppDialog();
  const [title, setTitle] = useState(offer?.title || (type === "TECHNICAL" ? "Technical proposal" : "Financial proposal"));
  const [body, setBody] = useState(String(offer?.content.body ?? ""));
  const [templateKey, setTemplateKey] = useState(String(offer?.content.template_key ?? "blank"));
  const originalItems = Array.isArray(offer?.content.items) ? offer.content.items as LineItem[] : [];
  const [items, setItems] = useState<LineItem[]>(originalItems.length ? originalItems : [{ description: "", quantity: 1, unit: "lot", unit_price: 0, tax_rate: 15 }]);
  const [currency, setCurrency] = useState(String(offer?.content.currency ?? "ETB"));
  const [margin, setMargin] = useState(asNumber(offer?.content.profit_margin, 0));
  const [notes, setNotes] = useState(String(offer?.content.notes ?? ""));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const readOnlyFinancial = type === "FINANCIAL" && !canViewFinancial;
  const readOnly = !canEdit || readOnlyFinancial || offer?.status === "IN_REVIEW";
  const subtotal = items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0), 0);
  const tax = items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0) * Number(item.tax_rate || 0) / 100, 0);
  const total = subtotal + tax + subtotal * margin / 100;

  async function action(actionName: "save" | "request_review" | "approve" | "request_changes", note = "") {
    setBusy(true);
    setMessage("");
    try {
      const content = type === "TECHNICAL" ? { body, template_key: templateKey } : { items, currency, profit_margin: margin, notes };
      const response = await fetch(`/api/tenders/${tenderId}/offers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, action: actionName, title, content, note }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The offer could not be updated.");
      setMessage(actionName === "save" ? `Saved as version ${data.offer.version}.` : `Offer status: ${data.offer.status.replaceAll("_", " ")}.`);
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The offer could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function requestChanges() {
    const note = await prompt({ title: "Request offer changes", description: "Tell the author what must be corrected.", inputLabel: "Review notes", placeholder: "Add specific, actionable changes", submitLabel: "Return offer", validate: (value) => value.trim().length < 3 ? "Add a clear review note." : null });
    if (note !== null) void action("request_changes", note);
  }

  async function applyTechnicalTemplate() {
    const template = technicalTemplates.find((item) => item.id === templateKey) ?? technicalTemplates[0];
    if (body.trim() && !(await confirm({ title: "Replace technical offer content?", description: "Applying this template replaces the current unsaved editor text. A saved version remains in the offer history.", confirmLabel: "Apply template" }))) return;
    setTitle(template.title);
    setBody(template.body);
  }

  function downloadWord() {
    const content = type === "TECHNICAL"
      ? `Tender offer: ${title}\nVersion: ${offer?.version ?? 1}\n\n${body}`
      : `Tender offer: ${title}\nVersion: ${offer?.version ?? 1}\nCurrency: ${currency}\n\n${items.map((item, index) => `${index + 1}. ${item.description} — ${item.quantity} ${item.unit} × ${currency} ${item.unit_price.toLocaleString("en-ET", { minimumFractionDigits: 2 })} (${item.tax_rate}% tax)`).join("\n")}\n\nProfit margin: ${margin}%\nSubtotal: ${currency} ${subtotal.toLocaleString("en-ET", { minimumFractionDigits: 2 })}\nTax: ${currency} ${tax.toLocaleString("en-ET", { minimumFractionDigits: 2 })}\nTotal incl. margin: ${currency} ${total.toLocaleString("en-ET", { minimumFractionDigits: 2 })}\n\n${notes}`;
    const bytes = generateAiDocumentDocx({ title, content, companyName, motto: "Always Welcome, Always Ready." });
    const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${type.toLowerCase()}-offer-v${offer?.version ?? 1}.docx`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (readOnlyFinancial) return <Card className="p-5"><h2 className="font-semibold text-[var(--betanor-navy)]">Confidential financial offer</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Your role does not have permission to view this tender’s pricing and cost information.</p></Card>;

  return <Card className="p-4 sm:p-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--betanor-blue)]">{type === "TECHNICAL" ? "Technical offer" : "Confidential · Financial offer"}</p><h2 className="mt-1 text-lg font-semibold text-[var(--betanor-navy)]">{type === "TECHNICAL" ? "Proposal editor" : "Pricing and cost schedule"}</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Prepare and save manually. No proposal content is generated from crawled tender data.</p></div><span className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${offer?.status === "APPROVED" ? "bg-emerald-50 text-emerald-800" : offer?.status === "IN_REVIEW" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{offer?.status?.replaceAll("_", " ") ?? "NOT STARTED"}{offer ? ` · v${offer.version}` : ""}</span></div>
    <div className="mt-5 grid gap-4">
      <div><FieldLabel required htmlFor={`offer-title-${type}`}>Offer title</FieldLabel><Input id={`offer-title-${type}`} value={title} onChange={(event) => setTitle(event.target.value)} disabled={readOnly} maxLength={240} /></div>
      {type === "TECHNICAL" ? <div className="space-y-3"><div className="flex flex-col gap-2 sm:flex-row sm:items-end"><div className="flex-1"><FieldLabel htmlFor="technical-template">Document template</FieldLabel><select id="technical-template" value={templateKey} onChange={(event) => setTemplateKey(event.target.value)} disabled={readOnly} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{technicalTemplates.map((template) => <option key={template.id} value={template.id}>{template.label}</option>)}</select></div><Button type="button" size="sm" variant="outline" disabled={readOnly} onClick={() => void applyTechnicalTemplate()}>Apply template</Button><Button type="button" size="sm" variant="outline" disabled={!onManageDocuments} onClick={onManageDocuments}>Upload or manage proposal files</Button></div><div><FieldLabel htmlFor="technical-body">Technical offer content</FieldLabel><textarea id="technical-body" value={body} onChange={(event) => setBody(event.target.value)} disabled={readOnly} rows={18} maxLength={100000} placeholder="Write the technical approach, methodology, work plan, staffing, quality controls, and compliance response." className="w-full rounded-xl border border-[var(--betanor-border)] bg-white px-3 py-3 text-sm leading-6 text-[var(--betanor-text)] disabled:bg-slate-50" /><p className="mt-1 text-xs text-[var(--betanor-muted)]">Text is saved as a versioned draft. Applying a template is manual; no crawled tender content is inserted automatically. Use the checklist to upload an existing proposal and other supporting files.</p></div></div> : <>
        <div className="flex flex-wrap items-end gap-3"><div className="w-28"><FieldLabel htmlFor="offer-currency">Currency</FieldLabel><select id="offer-currency" value={currency} onChange={(event) => setCurrency(event.target.value)} disabled={readOnly} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option>ETB</option><option>USD</option><option>EUR</option><option>GBP</option></select></div><div className="w-40"><FieldLabel htmlFor="offer-margin">Profit margin (%)</FieldLabel><Input id="offer-margin" type="number" min="0" max="100" step="0.01" value={margin} onChange={(event) => setMargin(Number(event.target.value))} disabled={readOnly} /></div><Button type="button" size="sm" variant="outline" disabled={readOnly} onClick={() => setItems((current) => [...current, { description: "", quantity: 1, unit: "lot", unit_price: 0, tax_rate: 15 }])}>Add cost line</Button></div>
        <div className="space-y-3">{items.map((item, index) => <div key={index} className="grid gap-2 rounded-xl border border-[var(--betanor-border)] p-3 sm:grid-cols-12"><div className="sm:col-span-4"><FieldLabel htmlFor={`offer-desc-${index}`}>Cost item</FieldLabel><Input id={`offer-desc-${index}`} value={item.description} disabled={readOnly} onChange={(event) => setItems((current) => current.map((row, i) => i === index ? { ...row, description: event.target.value } : row))} /></div><div className="sm:col-span-1"><FieldLabel htmlFor={`offer-qty-${index}`}>Qty</FieldLabel><Input id={`offer-qty-${index}`} type="number" min="0.001" step="any" value={item.quantity} disabled={readOnly} onChange={(event) => setItems((current) => current.map((row, i) => i === index ? { ...row, quantity: Number(event.target.value) } : row))} /></div><div className="sm:col-span-1"><FieldLabel htmlFor={`offer-unit-${index}`}>Unit</FieldLabel><Input id={`offer-unit-${index}`} value={item.unit} disabled={readOnly} onChange={(event) => setItems((current) => current.map((row, i) => i === index ? { ...row, unit: event.target.value } : row))} /></div><div className="sm:col-span-2"><FieldLabel htmlFor={`offer-price-${index}`}>Unit price</FieldLabel><Input id={`offer-price-${index}`} type="number" min="0" step="0.01" value={item.unit_price} disabled={readOnly} onChange={(event) => setItems((current) => current.map((row, i) => i === index ? { ...row, unit_price: Number(event.target.value) } : row))} /></div><div className="sm:col-span-2"><FieldLabel htmlFor={`offer-tax-${index}`}>Tax (%)</FieldLabel><Input id={`offer-tax-${index}`} type="number" min="0" max="100" step="0.01" value={item.tax_rate} disabled={readOnly} onChange={(event) => setItems((current) => current.map((row, i) => i === index ? { ...row, tax_rate: Number(event.target.value) } : row))} /></div><div className="flex items-end sm:col-span-2"><Button type="button" size="sm" variant="outline" disabled={readOnly || items.length === 1} onClick={() => setItems((current) => current.filter((_, i) => i !== index))}>Remove</Button></div></div>)}</div>
        <dl className="grid gap-2 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3"><div><dt className="text-xs text-[var(--betanor-muted)]">Subtotal</dt><dd className="mt-1 font-semibold">{currency} {subtotal.toLocaleString("en-ET", { minimumFractionDigits: 2 })}</dd></div><div><dt className="text-xs text-[var(--betanor-muted)]">Tax</dt><dd className="mt-1 font-semibold">{currency} {tax.toLocaleString("en-ET", { minimumFractionDigits: 2 })}</dd></div><div><dt className="text-xs text-[var(--betanor-muted)]">Total incl. margin</dt><dd className="mt-1 font-bold text-[var(--betanor-navy)]">{currency} {total.toLocaleString("en-ET", { minimumFractionDigits: 2 })}</dd></div></dl>
        <div><FieldLabel htmlFor="offer-notes">Pricing assumptions and notes</FieldLabel><textarea id="offer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} disabled={readOnly} rows={4} maxLength={20000} className="w-full rounded-xl border border-[var(--betanor-border)] px-3 py-3 text-sm" /></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-[var(--betanor-muted)]">Supplier quotations, cost evidence, and financial supporting documents can be added as checklist items in the Financial category. They remain subject to financial access controls.</p><Button type="button" size="sm" variant="outline" className="mt-3" disabled={!onManageDocuments} onClick={onManageDocuments}>Manage financial supporting documents</Button></div>
      </>}
    </div>
    {offer?.review_note ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><strong>Review note:</strong> {offer.review_note}</p> : null}
    {message ? <p className="mt-3 text-sm text-[var(--betanor-muted)]" role="status">{message}</p> : null}
    <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--betanor-border)] pt-4">
      {canEdit && !readOnlyFinancial && offer?.status !== "IN_REVIEW" ? <><Button type="button" size="sm" disabled={busy || title.trim().length < 2} onClick={() => void action("save")}>{busy ? "Saving…" : "Save draft"}</Button>{offer ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void action("request_review")}>Submit for review</Button> : null}</> : null}
      {canReview && offer?.status === "IN_REVIEW" ? <><Button type="button" size="sm" disabled={busy} onClick={() => void action("approve")}>Approve offer</Button><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void requestChanges()}>Request changes</Button></> : null}
      {offer ? <><Button type="button" size="sm" variant="outline" onClick={downloadWord}>Download Word</Button><a href={`/api/tenders/${tenderId}/offers/${type.toLowerCase()}/xlsx`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">Download Excel</a><a href={`/api/tenders/${tenderId}/offers/${type.toLowerCase()}/pdf`} className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">Download PDF</a><Button type="button" size="sm" variant="outline" onClick={() => window.print()}>Print</Button></> : null}
    </div>
    {versions.length ? <details className="mt-5 border-t border-[var(--betanor-border)] pt-4"><summary className="cursor-pointer text-sm font-semibold text-[var(--betanor-blue)]">Version history ({versions.length})</summary><ol className="mt-3 space-y-2">{versions.filter((version) => version.offer_id === offer?.id).map((version) => <li key={version.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">v{version.version} · {version.title} · {version.status.replaceAll("_", " ")} · {new Date(version.created_at).toLocaleString("en-ET")}</li>)}</ol></details> : null}
  </Card>;
}
