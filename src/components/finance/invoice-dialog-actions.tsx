"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { formatEtb, titleCase } from "@/lib/finance";

type Receipt = {
  receivedOn: string;
  amount: number;
  method: string | null;
  reference: string | null;
  withholdingAmount: number;
  withholdingRate: number;
  certificateNumber: string | null;
  certificateDate: string | null;
};

export type InvoiceDialogRecord = {
  id: string;
  invoiceNumber: string;
  status: string;
  issuedOn: string;
  dueOn: string | null;
  description: string;
  customerName: string | null;
  customerId: string | null;
  customerTin: string | null;
  customerVat: string | null;
  projectName: string | null;
  projectId: string | null;
  subtotal: number;
  vatRate: number;
  taxAmount: number;
  taxInclusive: boolean;
  totalAmount: number;
  outstanding: number;
  supplierTin: string | null;
  supplierVat: string | null;
  paymentTerms: string | null;
  placeOfSupply: string | null;
  receipts: Receipt[];
};

type Choice = { id: string; name: string; code?: string | null };

type Props = {
  invoice: InvoiceDialogRecord;
  customers: Choice[];
  projects: Choice[];
  workspace: { name?: string | null; legalName?: string | null; address?: string | null; tin?: string | null; vat?: string | null };
  canManage: boolean;
  updateAction?: (data: FormData) => void | Promise<void>;
  deleteAction?: () => void | Promise<void>;
};

type DialogMode = "view" | "update" | "delete" | "print" | null;

const controlClass = "min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-text)]";
const labelClass = "mb-1.5 block text-xs font-semibold text-[var(--betanor-muted)]";
const actionClass = "rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-xs font-semibold text-[var(--betanor-text)] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
const primaryClass = "rounded-lg bg-[var(--betanor-blue)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
const actionTones = {
  view: "border-sky-200 bg-gradient-to-br from-white to-sky-50 text-sky-800 shadow-sm hover:border-sky-400 hover:shadow-md",
  print: "border-violet-200 bg-gradient-to-br from-white to-violet-50 text-violet-800 shadow-sm hover:border-violet-400 hover:shadow-md",
  update: "border-amber-200 bg-gradient-to-br from-white to-amber-50 text-amber-900 shadow-sm hover:border-amber-400 hover:shadow-md",
  delete: "border-rose-200 bg-gradient-to-br from-white to-rose-50 text-rose-800 shadow-sm hover:border-rose-400 hover:shadow-md aria-disabled:opacity-55",
};

function ActionIcon({ mode }: { mode: Exclude<DialogMode, null> }) {
  const shared = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.8 };
  return <svg aria-hidden="true" className="size-4 shrink-0 transition-transform group-hover:scale-110" viewBox="0 0 24 24" {...shared}>
    {mode === "view" ? <><path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></> : null}
    {mode === "print" ? <><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7zM17 11h.01"/></> : null}
    {mode === "update" ? <><path d="m14 5 5 5M4 20l4.2-.9L20 7.3 16.7 4 4.9 15.8 4 20Z"/><path d="M13 20h7"/></> : null}
    {mode === "delete" ? <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/></> : null}
  </svg>;
}

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function startPrint(invoice: InvoiceDialogRecord, workspace: Props["workspace"]) {
  const popup = window.open("", `invoice-${invoice.id}`, "popup,width=900,height=850");
  if (!popup) return false;

  const receiptRows = invoice.receipts.map((receipt) => `<tr><td>${escapeHtml(receipt.receivedOn)}</td><td>${escapeHtml(formatEtb(receipt.amount))}</td><td>${escapeHtml(formatEtb(receipt.withholdingAmount))}</td><td>${escapeHtml(receipt.method || "—")}</td><td>${escapeHtml(receipt.reference || receipt.certificateNumber || "—")}</td></tr>`).join("");
  popup.onload = () => window.setTimeout(() => { popup.focus(); popup.print(); }, 250);
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(invoice.invoiceNumber)}</title><style>
    *{box-sizing:border-box}body{font:14px/1.5 Arial,sans-serif;color:#17253b;margin:0;padding:42px}header{display:flex;justify-content:space-between;border-bottom:2px solid #1d4ed8;padding-bottom:24px;margin-bottom:28px}h1{font-size:28px;margin:0 0 4px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#526178;margin:28px 0 10px}.muted{color:#64748b;font-size:12px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}.total{margin:24px 0 0 auto;width:330px}.total div{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #e2e8f0}.grand{font-size:18px;font-weight:700;color:#0f2746}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{text-align:left;border-bottom:1px solid #e2e8f0;padding:9px 6px;font-size:12px}th{color:#526178}@media print{body{padding:18mm}button{display:none}}
    </style></head><body><header><div><h1>${escapeHtml(workspace.legalName || workspace.name || "Betanor")}</h1><div class="muted">${escapeHtml(workspace.address || "")}</div><div class="muted">TIN: ${escapeHtml(invoice.supplierTin || workspace.tin || "—")} · VAT: ${escapeHtml(invoice.supplierVat || workspace.vat || "—")}</div></div><div style="text-align:right"><h1>INVOICE</h1><strong>${escapeHtml(invoice.invoiceNumber)}</strong><div class="muted">${escapeHtml(titleCase(invoice.status))}</div></div></header><div class="grid"><section><h2>Bill to</h2><strong>${escapeHtml(invoice.customerName || "Customer pending")}</strong><div class="muted">TIN: ${escapeHtml(invoice.customerTin || "—")}</div><div class="muted">VAT registration: ${escapeHtml(invoice.customerVat || "—")}</div></section><section><h2>Invoice details</h2><div>Issue date: ${escapeHtml(invoice.issuedOn)}</div><div>Due date: ${escapeHtml(invoice.dueOn || "—")}</div><div>Place of supply: ${escapeHtml(invoice.placeOfSupply || "Addis Ababa, Ethiopia")}</div><div>Payment terms: ${escapeHtml(invoice.paymentTerms || "—")}</div></section></div><h2>Service / deliverable</h2><table><thead><tr><th>Description</th><th>Subtotal</th><th>VAT rate</th><th>VAT amount</th><th>Total</th></tr></thead><tbody><tr><td>${escapeHtml(invoice.description)}</td><td>${escapeHtml(formatEtb(invoice.subtotal))}</td><td>${escapeHtml(invoice.vatRate)}%</td><td>${escapeHtml(formatEtb(invoice.taxAmount))}</td><td>${escapeHtml(formatEtb(invoice.totalAmount))}</td></tr></tbody></table><div class="total"><div><span>Subtotal</span><span>${escapeHtml(formatEtb(invoice.subtotal))}</span></div><div><span>VAT (${escapeHtml(invoice.vatRate)}%) ${invoice.taxInclusive ? "included" : ""}</span><span>${escapeHtml(formatEtb(invoice.taxAmount))}</span></div><div class="grand"><span>Invoice total</span><span>${escapeHtml(formatEtb(invoice.totalAmount))}</span></div><div><span>Received</span><span>${escapeHtml(formatEtb(invoice.totalAmount - invoice.outstanding))}</span></div><div><strong>Outstanding</strong><strong>${escapeHtml(formatEtb(invoice.outstanding))}</strong></div></div>${invoice.receipts.length ? `<h2>Receipts recorded</h2><table><thead><tr><th>Date</th><th>Cash</th><th>Withholding</th><th>Method</th><th>Reference</th></tr></thead><tbody>${receiptRows}</tbody></table>` : ""}<p class="muted" style="margin-top:40px">This invoice record is issued in ETB. Retain supporting payment and tax documents for reconciliation.</p></body></html>`);
  popup.document.close();
  return true;
}

function Value({ label, value }: { label: string; value: string | number | null | undefined }) {
  return <div><p className={labelClass}>{label}</p><p className="break-words text-sm text-[var(--betanor-navy)]">{value || "—"}</p></div>;
}

export function InvoiceDialogActions({ invoice, customers, projects, workspace, canManage, updateAction, deleteAction }: Props) {
  const [mode, setMode] = useState<DialogMode>(null);
  const [printBlocked, setPrintBlocked] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const canChange = canManage && invoice.status === "draft" && invoice.receipts.length === 0;
  const canDelete = canManage && invoice.status === "draft" && invoice.receipts.length === 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mode && !dialog.open) dialog.showModal();
    if (!mode && dialog.open) dialog.close();
  }, [mode]);

  const close = () => { setMode(null); setPrintBlocked(false); };
  const print = () => setPrintBlocked(!startPrint(invoice, workspace));
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    dialog.style.position = "fixed";
    dialog.style.margin = "0";
    dialog.style.right = "auto";
    dialog.style.bottom = "auto";
    dialog.style.transform = "none";
    dialog.style.left = `${rect.left}px`;
    dialog.style.top = `${rect.top}px`;
    dragRef.current = { offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dialog = dialogRef.current;
    const drag = dragRef.current;
    if (!dialog || !drag) return;
    const rect = dialog.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const left = Math.min(Math.max(8, event.clientX - drag.offsetX), maxLeft);
    const top = Math.min(Math.max(8, event.clientY - drag.offsetY), maxTop);
    dialog.style.left = `${left}px`;
    dialog.style.top = `${top}px`;
  };
  const endDrag = () => { dragRef.current = null; };

  return <>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button className={`group inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-bold transition hover:-translate-y-0.5 sm:px-3 sm:text-xs ${actionTones.view}`} onClick={() => setMode("view")} type="button"><ActionIcon mode="view"/>View</button>
      <button className={`group inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-bold transition hover:-translate-y-0.5 sm:px-3 sm:text-xs ${actionTones.print}`} onClick={() => setMode("print")} type="button"><ActionIcon mode="print"/>Print</button>
      {canManage ? <>
        <button aria-disabled={!canChange} className={`group inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-bold transition hover:-translate-y-0.5 sm:px-3 sm:text-xs ${actionTones.update} ${canChange ? "" : "opacity-50"}`} onClick={() => setMode("update")} title={canChange ? "Update invoice" : "Only unpaid draft invoices can be updated"} type="button"><ActionIcon mode="update"/>Update</button>
        <button aria-disabled={!canDelete} className={`group inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-bold transition hover:-translate-y-0.5 sm:px-3 sm:text-xs ${actionTones.delete} ${canDelete ? "" : "opacity-50"}`} onClick={() => setMode("delete")} title={canDelete ? "Delete invoice draft" : "Only unpaid draft invoices can be deleted"} type="button"><ActionIcon mode="delete"/>Delete</button>
      </> : null}
    </div>

    <dialog ref={dialogRef} aria-labelledby={`invoice-dialog-title-${invoice.id}`} className="max-h-[92vh] w-[min(94vw,860px)] overflow-y-auto rounded-2xl border border-[var(--betanor-border)] bg-white p-0 text-[var(--betanor-text)] shadow-2xl backdrop:bg-slate-950/45" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--betanor-border)] bg-white px-4 py-3 sm:px-6 sm:py-4"><div className="flex min-w-0 flex-1 touch-none cursor-move items-center gap-3" onPointerCancel={endDrag} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}><span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-lg leading-none text-[var(--betanor-blue)]">⠿</span><span className="min-w-0"><span className="block text-xs font-semibold tracking-wide text-[var(--betanor-blue)] uppercase">Invoice · {titleCase(invoice.status)}</span><h2 className="mt-1 truncate text-base font-semibold text-[var(--betanor-navy)] sm:text-lg" id={`invoice-dialog-title-${invoice.id}`}>{invoice.invoiceNumber}</h2><span className="hidden text-[10px] text-[var(--betanor-muted)] sm:block">Drag here to move this window</span></span></div><button aria-label="Close dialog" className={actionClass} onClick={close} type="button">Close</button></div>

      {mode === "view" ? <div className="space-y-6 p-6"><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"><Value label="Customer" value={invoice.customerName}/><Value label="Project" value={invoice.projectName}/><Value label="Service / deliverable" value={invoice.description}/><Value label="Issue date" value={invoice.issuedOn}/><Value label="Due date" value={invoice.dueOn}/><Value label="Place of supply" value={invoice.placeOfSupply}/><Value label="Customer TIN" value={invoice.customerTin}/><Value label="Customer VAT registration" value={invoice.customerVat}/><Value label="Betanor TIN" value={invoice.supplierTin || workspace.tin}/><Value label="Payment terms" value={invoice.paymentTerms}/><Value label="Subtotal" value={formatEtb(invoice.subtotal)}/><Value label={`VAT (${invoice.vatRate}%)`} value={formatEtb(invoice.taxAmount)}/><Value label="Invoice total" value={formatEtb(invoice.totalAmount)}/><Value label="Received" value={formatEtb(invoice.totalAmount - invoice.outstanding)}/><Value label="Outstanding" value={formatEtb(invoice.outstanding)}/></div><section><h3 className="text-sm font-semibold text-[var(--betanor-navy)]">Receipts and withholding</h3>{invoice.receipts.length ? <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--betanor-border)]"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-slate-50 text-[var(--betanor-muted)]"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Cash</th><th className="px-3 py-2">Withholding</th><th className="px-3 py-2">Certificate</th><th className="px-3 py-2">Method / reference</th></tr></thead><tbody>{invoice.receipts.map((receipt, index) => <tr className="border-t border-[var(--betanor-border)]" key={`${receipt.receivedOn}-${index}`}><td className="px-3 py-2">{receipt.receivedOn}</td><td className="px-3 py-2">{formatEtb(receipt.amount)}</td><td className="px-3 py-2">{formatEtb(receipt.withholdingAmount)}{receipt.withholdingRate ? ` · ${receipt.withholdingRate}%` : ""}</td><td className="px-3 py-2">{receipt.certificateNumber || "—"}{receipt.certificateDate ? ` · ${receipt.certificateDate}` : ""}</td><td className="px-3 py-2">{[receipt.method, receipt.reference].filter(Boolean).join(" · ") || "—"}</td></tr>)}</tbody></table></div> : <p className="mt-2 text-sm text-[var(--betanor-muted)]">No receipts recorded.</p>}</section><div className="flex justify-end"><button className={actionClass} onClick={close} type="button">Done</button></div></div> : null}

      {mode === "update" ? <div className="p-6">{canChange && updateAction ? <><p className="mb-5 text-sm text-[var(--betanor-muted)]">Update this unpaid draft. Submitted invoices and invoices with receipts are locked to preserve their accounting trail.</p><form action={updateAction} className="grid gap-4 sm:grid-cols-2"><div className="sm:col-span-2"><label className={labelClass} htmlFor={`update-description-${invoice.id}`}>Service / deliverable</label><input className={controlClass} defaultValue={invoice.description} id={`update-description-${invoice.id}`} name="description" required/></div><div><label className={labelClass} htmlFor={`update-customer-${invoice.id}`}>Customer</label><select className={controlClass} defaultValue={invoice.customerId ?? ""} id={`update-customer-${invoice.id}`} name="customerId"><option value="">Customer to be assigned</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div><div><label className={labelClass} htmlFor={`update-project-${invoice.id}`}>Project</label><select className={controlClass} defaultValue={invoice.projectId ?? ""} id={`update-project-${invoice.id}`} name="projectId"><option value="">No project linked</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.code ? ` · ${project.code}` : ""}</option>)}</select></div><div><label className={labelClass} htmlFor={`update-amount-${invoice.id}`}>Amount {invoice.taxInclusive ? "including" : "before"} VAT (ETB)</label><input className={controlClass} defaultValue={invoice.taxInclusive ? invoice.totalAmount : invoice.subtotal} id={`update-amount-${invoice.id}`} min="0.01" name="amount" required step="0.01" type="number"/></div><div><label className={labelClass} htmlFor={`update-vat-${invoice.id}`}>VAT rate (%)</label><input className={controlClass} defaultValue={invoice.vatRate} id={`update-vat-${invoice.id}`} min="0" max="100" name="vatRate" required step="0.01" type="number"/></div><label className="flex items-center gap-2 text-sm sm:col-span-2"><input defaultChecked={invoice.taxInclusive} name="taxInclusive" type="checkbox"/> Amount includes VAT</label><div><label className={labelClass} htmlFor={`update-issued-${invoice.id}`}>Issue date</label><input className={controlClass} defaultValue={invoice.issuedOn} id={`update-issued-${invoice.id}`} name="issuedOn" required type="date"/></div><div><label className={labelClass} htmlFor={`update-due-${invoice.id}`}>Due date</label><input className={controlClass} defaultValue={invoice.dueOn ?? ""} id={`update-due-${invoice.id}`} name="dueOn" type="date"/></div><div><label className={labelClass} htmlFor={`update-supplier-tin-${invoice.id}`}>Betanor TIN</label><input className={controlClass} defaultValue={invoice.supplierTin ?? workspace.tin ?? ""} id={`update-supplier-tin-${invoice.id}`} name="supplierTin"/></div><div><label className={labelClass} htmlFor={`update-supplier-vat-${invoice.id}`}>Betanor VAT registration</label><input className={controlClass} defaultValue={invoice.supplierVat ?? workspace.vat ?? ""} id={`update-supplier-vat-${invoice.id}`} name="supplierVat"/></div><div><label className={labelClass} htmlFor={`update-customer-tin-${invoice.id}`}>Customer TIN</label><input className={controlClass} defaultValue={invoice.customerTin ?? ""} id={`update-customer-tin-${invoice.id}`} name="customerTin"/></div><div><label className={labelClass} htmlFor={`update-customer-vat-${invoice.id}`}>Customer VAT registration</label><input className={controlClass} defaultValue={invoice.customerVat ?? ""} id={`update-customer-vat-${invoice.id}`} name="customerVat"/></div><div><label className={labelClass} htmlFor={`update-terms-${invoice.id}`}>Payment terms</label><input className={controlClass} defaultValue={invoice.paymentTerms ?? ""} id={`update-terms-${invoice.id}`} name="paymentTerms"/></div><div><label className={labelClass} htmlFor={`update-place-${invoice.id}`}>Place of supply</label><input className={controlClass} defaultValue={invoice.placeOfSupply ?? "Addis Ababa, Ethiopia"} id={`update-place-${invoice.id}`} name="placeOfSupply"/></div><div className="flex justify-end gap-2 pt-2 sm:col-span-2"><button className={actionClass} onClick={close} type="button">Cancel</button><button className={primaryClass} type="submit">Save changes</button></div></form></> : <p className="text-sm text-[var(--betanor-muted)]">Only unpaid draft invoices can be updated. This invoice is locked to preserve its accounting history.</p>}</div> : null}

      {mode === "delete" ? <div className="p-6">{canDelete && deleteAction ? <><p className="text-sm leading-6 text-[var(--betanor-muted)]">Delete draft <strong className="text-[var(--betanor-navy)]">{invoice.invoiceNumber}</strong>? This permanently removes the invoice and its line items. Invoices with receipts or submitted status cannot be deleted.</p><form action={deleteAction} className="mt-6 flex justify-end gap-2"><button className={actionClass} onClick={close} type="button">Cancel</button><button className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800" type="submit">Delete invoice</button></form></> : <><p className="text-sm text-[var(--betanor-muted)]">Only unpaid draft invoices can be deleted. This invoice is locked to preserve its accounting history.</p><button className={`${actionClass} mt-5`} onClick={close} type="button">Close</button></>}</div> : null}

      {mode === "print" ? <div className="p-6"><p className="text-sm text-[var(--betanor-muted)]">Open a clean invoice copy in a separate print window. Allow pop-ups for this site if the print window does not open.</p><div className="mt-5 rounded-xl border border-[var(--betanor-border)] p-6"><div className="flex flex-col justify-between gap-5 border-b border-[var(--betanor-border)] pb-5 sm:flex-row"><div><p className="text-xl font-semibold text-[var(--betanor-navy)]">{workspace.legalName || workspace.name || "Betanor"}</p><p className="text-xs text-[var(--betanor-muted)]">{workspace.address || ""}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">TIN {invoice.supplierTin || workspace.tin || "—"}</p></div><div className="sm:text-right"><p className="text-xl font-bold tracking-widest text-[var(--betanor-blue)]">INVOICE</p><p className="font-semibold">{invoice.invoiceNumber}</p><p className="text-xs text-[var(--betanor-muted)]">{titleCase(invoice.status)}</p></div></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><Value label="Bill to" value={invoice.customerName}/><Value label="Customer TIN" value={invoice.customerTin}/><Value label="Issue date" value={invoice.issuedOn}/><Value label="Due date" value={invoice.dueOn}/><Value label="Service / deliverable" value={invoice.description}/><Value label="Place of supply" value={invoice.placeOfSupply}/></div><div className="mt-6 space-y-2 border-t border-[var(--betanor-border)] pt-4 text-sm"><div className="flex justify-between"><span>Subtotal</span><span>{formatEtb(invoice.subtotal)}</span></div><div className="flex justify-between"><span>VAT ({invoice.vatRate}%)</span><span>{formatEtb(invoice.taxAmount)}</span></div><div className="flex justify-between border-t border-[var(--betanor-border)] pt-3 text-base font-bold"><span>Total ETB</span><span>{formatEtb(invoice.totalAmount)}</span></div><div className="flex justify-between text-xs text-[var(--betanor-muted)]"><span>Outstanding</span><span>{formatEtb(invoice.outstanding)}</span></div></div></div>{printBlocked ? <p className="mt-3 text-sm text-red-700">The print window was blocked. Allow pop-ups for Betanor, then try again.</p> : null}<div className="mt-5 flex justify-end gap-2"><button className={actionClass} onClick={close} type="button">Close</button><button className={primaryClass} onClick={print} type="button">Open print window</button></div></div> : null}
    </dialog>
  </>;
}
