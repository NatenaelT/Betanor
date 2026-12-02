import Link from "next/link";
import { revalidatePath } from "next/cache";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { financeTone, formatEtb, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

async function createInvoice(data: FormData) {
  "use server";
  const workspaceId = String(data.get("workspaceId") ?? "");
  const title = String(data.get("description") ?? "").trim();
  const amount = Number(data.get("amount") ?? 0);
  const vatRate = Number(data.get("vatRate") ?? 0);
  const taxInclusive = data.get("taxInclusive") === "on";
  if (!workspaceId || !title || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) return;
  const taxAmount = taxInclusive ? amount - amount / (1 + vatRate / 100) : amount * vatRate / 100;
  const subtotal = taxInclusive ? amount - taxAmount : amount;
  const total = taxInclusive ? amount : amount + taxAmount;
  const supabase = await createClient();
  const invoiceNumber = `BTNR-INV-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
  const { data: invoice, error } = await supabase.from("invoices").insert({
    workspace_id: workspaceId,
    invoice_number: invoiceNumber,
    customer_id: String(data.get("customerId") ?? "") || null,
    project_id: String(data.get("projectId") ?? "") || null,
    issued_on: String(data.get("issuedOn") ?? "") || new Date().toISOString().slice(0, 10),
    due_on: String(data.get("dueOn") ?? "") || null,
    currency_code: "ETB",
    subtotal,
    vat_rate: vatRate,
    tax_amount: taxAmount,
    tax_inclusive: taxInclusive,
    total_amount: total,
    supplier_tin: String(data.get("supplierTin") ?? "").trim() || null,
    supplier_vat_registration_number: String(data.get("supplierVat") ?? "").trim() || null,
    customer_tin: String(data.get("customerTin") ?? "").trim() || null,
    customer_vat_registration_number: String(data.get("customerVat") ?? "").trim() || null,
    payment_terms: String(data.get("paymentTerms") ?? "").trim() || null,
    place_of_supply: String(data.get("placeOfSupply") ?? "").trim() || "Addis Ababa, Ethiopia",
    status: "draft",
  }).select("id").single();
  if (invoice && !error) {
    await supabase.from("invoice_lines").insert({ invoice_id: invoice.id, line_number: 1, description: title, quantity: 1, unit_price: subtotal, line_total: subtotal });
    revalidatePath("/workspace/invoices");
    revalidatePath("/workspace/finance");
  }
}

async function submitInvoice(invoiceId: string) {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update({ status: "submitted", updated_at: new Date().toISOString() }).eq("id", invoiceId).eq("status", "draft");
  if (!error) { revalidatePath("/workspace/invoices"); revalidatePath("/workspace/finance"); }
}

async function approveInvoice(invoiceId: string) {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", invoiceId).in("status", ["submitted", "in_review"]);
  if (!error) { revalidatePath("/workspace/invoices"); revalidatePath("/workspace/finance"); }
}

async function recordPayment(invoiceId: string, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const cashAmount = Number(data.get("amount") ?? 0);
  const withholdingBase = Number(data.get("withholdingBase") ?? 0);
  const withholdingRate = Number(data.get("withholdingRate") ?? 0);
  const withholdingAmount = Math.round(withholdingBase * withholdingRate) / 100;
  const certificate = String(data.get("withholdingCertificate") ?? "").trim();
  if (!access.workspaceId || !access.permissions.has("finance.create") || !Number.isFinite(cashAmount) || cashAmount < 0 || !Number.isFinite(withholdingBase) || withholdingBase < 0 || !Number.isFinite(withholdingRate) || withholdingRate < 0 || withholdingRate > 100 || cashAmount + withholdingAmount <= 0) return;
  const { data: invoice } = await supabase.from("invoices").select("id,total_amount").eq("id", invoiceId).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!invoice) return;
  const { data: priorPayments } = await supabase.from("payments").select("amount,withholding_amount").eq("invoice_id", invoiceId);
  const settled = (priorPayments ?? []).reduce((sum, payment) => sum + Number(payment.amount ?? 0) + Number(payment.withholding_amount ?? 0), 0);
  if (cashAmount + withholdingAmount > Number(invoice.total_amount) - settled + 0.01) return;
  const { error } = await supabase.from("payments").insert({ invoice_id: invoiceId, received_on: String(data.get("receivedOn") ?? "") || new Date().toISOString().slice(0, 10), amount: cashAmount, withholding_base_amount: withholdingBase, withholding_rate: withholdingRate, withholding_amount: withholdingAmount, withholding_certificate_number: certificate || null, withholding_certificate_date: String(data.get("withholdingCertificateDate") ?? "") || null, currency_code: "ETB", method: String(data.get("method") ?? "").trim() || null, reference: String(data.get("reference") ?? "").trim() || null });
  if (!error) { revalidatePath("/workspace/invoices"); revalidatePath("/workspace/finance"); }
}

export default async function InvoicesPage() {
  const supabase = await createClient();
  const { workspaceId, workspace, permissions } = await resolveWorkspace(supabase);
  const canCreate = permissions.has("finance.create");
  const canApprove = permissions.has("finance.approve");
  const [customersResult, projectsResult, invoicesResult] = workspaceId
    ? await Promise.all([
      supabase.from("customers").select("id,name,tin,vat_registration_number").eq("workspace_id", workspaceId).order("name"),
      supabase.from("projects").select("id,name,project_code").eq("workspace_id", workspaceId).order("name"),
      supabase.from("invoices").select("id,invoice_number,issued_on,due_on,subtotal,vat_rate,tax_amount,tax_inclusive,total_amount,currency_code,status,payment_terms,place_of_supply,customer_tin,customer_vat_registration_number,customers(name,tin,vat_registration_number),projects(name,project_code),payments(amount,withholding_base_amount,withholding_rate,withholding_amount,withholding_certificate_number,withholding_certificate_date,received_on,method,reference)").eq("workspace_id", workspaceId).order("issued_on", { ascending: false }).limit(80),
    ])
    : [{ data: [] }, { data: [] }, { data: [], error: null }];
  const invoices = invoicesResult.data ?? [];
  const invoiced = invoices.reduce((sum, invoice) => sum + Number(invoice.total_amount ?? 0), 0);
  const received = invoices.reduce((sum, invoice) => sum + (invoice.payments ?? []).reduce((paymentSum, payment) => paymentSum + Number(payment.amount ?? 0), 0), 0);
  const withholdingCollected = invoices.reduce((sum, invoice) => sum + (invoice.payments ?? []).reduce((paymentSum, payment) => paymentSum + Number(payment.withholding_amount ?? 0), 0), 0);
  const settled = received + withholdingCollected;

  return <main className="mx-auto max-w-7xl px-6 py-10 lg:px-8"><div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · receivables</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Issue, evidence, collect.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Create a controlled ETB invoice linked to the customer and delivery project, preserve VAT/TIN evidence, then record bank or cash receipts against the outstanding balance.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)] hover:underline">← Finance overview</Link></div>{!workspaceId ? <Card className="mt-8 p-6">Finance access is required.</Card> : <>
    <div className="mt-8 grid gap-4 sm:grid-cols-4"><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Invoiced</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(invoiced)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{invoices.length} invoice{invoices.length === 1 ? "" : "s"}</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Cash received</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(received)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Bank and cash receipts</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Withheld by customers</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(withholdingCollected)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Certificate-backed settlement</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Outstanding</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(Math.max(invoiced - settled, 0))}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">After cash and withholding</p></Card></div>
    {canCreate ? <Card className="mt-8 p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Create invoice draft</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">The default VAT suggestion is 15%; confirm the applicable Ethiopian tax treatment with your tax adviser before issue. This record is not a substitute for an approved fiscal device or statutory tax invoice.</p><form action={createInvoice} className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-4"><input type="hidden" name="workspaceId" value={workspaceId}/><div className="lg:col-span-2"><FieldLabel htmlFor="invoice-description">Service / deliverable</FieldLabel><Input id="invoice-description" name="description" required/></div><div><FieldLabel htmlFor="invoice-customer">Customer</FieldLabel><select id="invoice-customer" name="customerId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Customer to be assigned</option>{customersResult.data?.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div><div><FieldLabel htmlFor="invoice-project">Project</FieldLabel><select id="invoice-project" name="projectId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No project linked</option>{projectsResult.data?.map((project) => <option key={project.id} value={project.id}>{project.name} · {project.project_code}</option>)}</select></div><div><FieldLabel htmlFor="invoice-amount">Amount before VAT (ETB)</FieldLabel><Input id="invoice-amount" min="0.01" name="amount" required step="0.01" type="number"/></div><div><FieldLabel htmlFor="invoice-vat">VAT rate (%)</FieldLabel><Input id="invoice-vat" defaultValue="15" min="0" max="100" name="vatRate" required step="0.01" type="number"/></div><div className="flex items-end pb-2"><label className="flex items-center gap-2 text-sm text-[var(--betanor-text)]"><input name="taxInclusive" type="checkbox"/> Amount includes VAT</label></div><div><FieldLabel htmlFor="invoice-issued">Issue date</FieldLabel><Input id="invoice-issued" name="issuedOn" required type="date"/></div><div><FieldLabel htmlFor="invoice-due">Due date</FieldLabel><Input id="invoice-due" name="dueOn" type="date"/></div><div><FieldLabel htmlFor="invoice-payment-terms">Payment terms</FieldLabel><Input id="invoice-payment-terms" name="paymentTerms"/></div><div><FieldLabel htmlFor="invoice-place">Place of supply</FieldLabel><Input id="invoice-place" defaultValue="Addis Ababa, Ethiopia" name="placeOfSupply"/></div><div><FieldLabel htmlFor="invoice-supplier-tin">Betanor TIN</FieldLabel><Input id="invoice-supplier-tin" defaultValue={workspace?.tin ?? ""} name="supplierTin"/></div><div><FieldLabel htmlFor="invoice-supplier-vat">Betanor VAT registration</FieldLabel><Input id="invoice-supplier-vat" defaultValue={workspace?.vat_registration_number ?? ""} name="supplierVat"/></div><div><FieldLabel htmlFor="invoice-customer-tin">Customer TIN</FieldLabel><Input id="invoice-customer-tin" name="customerTin"/></div><div><FieldLabel htmlFor="invoice-customer-vat">Customer VAT registration</FieldLabel><Input id="invoice-customer-vat" name="customerVat"/></div><div className="lg:col-span-4"><Button type="submit">Save invoice draft</Button></div></form></Card> : <Card className="mt-8 p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Invoice creation is restricted</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Your role can read receivables but cannot create or record finance transactions.</p></Card>}
    <Card className="mt-8 overflow-hidden"><div className="flex items-center justify-between border-b border-[var(--betanor-border)] px-5 py-4"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Invoice ledger</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Cash received and customer withholding certificates settle invoice balances.</p></div><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--betanor-blue)]">ETB</span></div>{invoices.length ? <div className="divide-y divide-[var(--betanor-border)]">{invoices.map((invoice) => { const paid = (invoice.payments ?? []).reduce((sum, payment) => sum + Number(payment.amount ?? 0) + Number(payment.withholding_amount ?? 0), 0); const balance = Math.max(Number(invoice.total_amount ?? 0) - paid, 0); return <div key={invoice.id} className="px-5 py-5"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[var(--betanor-navy)]">{invoice.invoice_number}</p><Badge tone={financeTone(invoice.status)}>{titleCase(invoice.status)}</Badge></div><p className="mt-1 text-xs text-[var(--betanor-muted)]">{invoice.customers?.[0]?.name || "Customer pending"}{invoice.projects?.[0]?.name ? ` · ${invoice.projects[0].name}` : ""} · Issued {invoice.issued_on}{invoice.due_on ? ` · Due ${invoice.due_on}` : ""}</p><p className="mt-2 text-xs text-[var(--betanor-muted)]">Subtotal {formatEtb(invoice.subtotal)} · VAT {invoice.vat_rate}% ({formatEtb(invoice.tax_amount)}) · {invoice.tax_inclusive ? "VAT inclusive" : "VAT exclusive"}</p>{(invoice.payments ?? []).filter((payment) => Number(payment.withholding_amount) > 0).map((payment, index) => <p key={index} className="mt-2 text-xs text-[var(--betanor-muted)]">Withholding {payment.withholding_rate}% · {formatEtb(payment.withholding_amount)} · Certificate {payment.withholding_certificate_number || "pending"}{payment.withholding_certificate_date ? ` · ${payment.withholding_certificate_date}` : ""}</p>)}</div><div className="flex items-center gap-5"><div className="text-right"><p className="text-lg font-semibold text-[var(--betanor-navy)]">{formatEtb(invoice.total_amount)}</p><p className="text-[10px] text-[var(--betanor-muted)]">{formatEtb(balance)} outstanding</p></div>{canCreate && invoice.status === "draft" ? <form action={submitInvoice.bind(null, invoice.id)}><Button size="sm" type="submit">Submit</Button></form> : null}{canApprove && (invoice.status === "submitted" || invoice.status === "in_review") ? <form action={approveInvoice.bind(null, invoice.id)}><Button size="sm" type="submit">Approve</Button></form> : null}</div></div><div className="mt-4 rounded-lg bg-slate-50 p-4"><div className="flex items-center justify-between"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Record receipt</p><p className="text-xs text-[var(--betanor-muted)]">{invoice.payments?.length ?? 0} receipt{invoice.payments?.length === 1 ? "" : "s"}</p></div>{canCreate ? <form action={recordPayment.bind(null, invoice.id)} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Cash received (ETB)" min="0" name="amount" placeholder="Cash received (ETB)" step="0.01" type="number"/><Input aria-label="Receipt date" name="receivedOn" type="date"/><Input aria-label="Payment method" name="method" placeholder="Method (bank / cash)"/><Input aria-label="Bank reference" name="reference" placeholder="Bank reference"/><Input aria-label="Withholding taxable base (ETB)" min="0" name="withholdingBase" placeholder="Withholding base (ETB)" step="0.01" type="number"/><Input aria-label="Withholding rate (%)" min="0" max="100" name="withholdingRate" placeholder="Withholding rate (%)" step="0.01" type="number"/><Input aria-label="Withholding certificate number" name="withholdingCertificate" placeholder="Certificate number"/><Input aria-label="Certificate date" name="withholdingCertificateDate" type="date"/><p className="self-center text-xs text-[var(--betanor-muted)]">Withheld amount is calculated from base × rate. Keep the certificate reference for reconciliation.</p><Button size="sm" type="submit">Record receipt</Button></form> : <p className="mt-2 text-xs text-[var(--betanor-muted)]">Receipt entry is limited to finance operators.</p>}</div></div>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No invoices have been created.</p>}</Card>
  </>}</main>;
}
