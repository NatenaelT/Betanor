import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { InvoiceDialogActions } from "@/components/finance/invoice-dialog-actions";
import { financeTone, formatEtb, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const pageSize = 40;
const statuses = ["draft", "submitted", "in_review", "approved", "rejected", "cancelled"] as const;

function readInvoiceForm(data: FormData) {
  const description = String(data.get("description") ?? "").trim();
  const amount = Number(data.get("amount") ?? 0);
  const vatRate = Number(data.get("vatRate") ?? 0);
  const taxInclusive = data.get("taxInclusive") === "on";
  const issuedOn = String(data.get("issuedOn") ?? "");
  const dueOn = String(data.get("dueOn") ?? "");

  if (!description || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn) || (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn))) return null;

  const taxAmount = Math.round((taxInclusive ? amount - amount / (1 + vatRate / 100) : amount * vatRate / 100) * 100) / 100;
  const subtotal = Math.round((taxInclusive ? amount - taxAmount : amount) * 100) / 100;
  const total = Math.round((taxInclusive ? amount : amount + taxAmount) * 100) / 100;

  return {
    description,
    values: {
      customer_id: String(data.get("customerId") ?? "") || null,
      project_id: String(data.get("projectId") ?? "") || null,
      issued_on: issuedOn,
      due_on: dueOn || null,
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
      updated_at: new Date().toISOString(),
    },
  };
}

function ethiopiaToday() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Africa/Addis_Ababa",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

async function createInvoice(data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const invoice = readInvoiceForm(data);
  if (!access.workspaceId || !access.permissions.has("finance.create") || !invoice) return;

  const invoiceNumber = `BTNR-INV-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
  const { data: created, error } = await supabase.from("invoices").insert({
    ...invoice.values,
    workspace_id: access.workspaceId,
    invoice_number: invoiceNumber,
    currency_code: "ETB",
    status: "draft",
  }).select("id").single();

  if (created && !error) {
    await supabase.from("invoice_lines").insert({ invoice_id: created.id, line_number: 1, description: invoice.description, quantity: 1, unit_price: invoice.values.subtotal, line_total: invoice.values.subtotal });
    revalidatePath("/workspace/invoices");
    revalidatePath("/workspace/finance");
  }
}

async function updateInvoice(invoiceId: string, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const invoice = readInvoiceForm(data);
  if (!access.workspaceId || !access.permissions.has("finance.create") || !invoice) return;

  const { data: existing } = await supabase.from("invoices").select("id,status,payments(amount,withholding_amount)")
    .eq("id", invoiceId).eq("workspace_id", access.workspaceId).maybeSingle();
  const settled = (existing?.payments ?? []).reduce((sum, payment) => sum + Number(payment.amount ?? 0) + Number(payment.withholding_amount ?? 0), 0);
  if (!existing || existing.status !== "draft" || settled > 0) return;

  const { data: updated, error } = await supabase.from("invoices").update(invoice.values)
    .eq("id", invoiceId).eq("workspace_id", access.workspaceId).eq("status", "draft").select("id").maybeSingle();
  if (!updated || error) return;

  const { data: line } = await supabase.from("invoice_lines").select("id").eq("invoice_id", invoiceId).order("line_number").limit(1).maybeSingle();
  const lineValues = { description: invoice.description, quantity: 1, unit_price: invoice.values.subtotal, line_total: invoice.values.subtotal };
  if (line) {
    await supabase.from("invoice_lines").update(lineValues).eq("id", line.id);
  } else {
    await supabase.from("invoice_lines").insert({ invoice_id: invoiceId, line_number: 1, ...lineValues });
  }

  revalidatePath("/workspace/invoices");
  revalidatePath("/workspace/finance");
}

async function deleteInvoice(invoiceId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;

  const { data: invoice } = await supabase.from("invoices").select("id,status,payments(id)")
    .eq("id", invoiceId).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!invoice || invoice.status !== "draft" || (invoice.payments?.length ?? 0) > 0) return;

  const { error } = await supabase.from("invoices").delete().eq("id", invoiceId)
    .eq("workspace_id", access.workspaceId).eq("status", "draft");
  if (!error) {
    revalidatePath("/workspace/invoices");
    revalidatePath("/workspace/finance");
  }
}

async function submitInvoice(invoiceId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const { error } = await supabase.from("invoices").update({ status: "submitted", updated_at: new Date().toISOString() })
    .eq("id", invoiceId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  if (!error) { revalidatePath("/workspace/invoices"); revalidatePath("/workspace/finance"); }
}

async function approveInvoice(invoiceId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.approve")) return;
  const { error } = await supabase.from("invoices").update({ status: "approved", updated_at: new Date().toISOString() })
    .eq("id", invoiceId).eq("workspace_id", access.workspaceId).in("status", ["submitted", "in_review"]);
  if (!error) { revalidatePath("/workspace/invoices"); revalidatePath("/workspace/finance"); }
}

async function recordPayment(invoiceId: string, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const returnTo = safeInvoiceReturnPath(data.get("returnTo"));
  const cashAmount = String(data.get("amount") ?? "").trim() || "0";
  const withholdingBase = String(data.get("withholdingBase") ?? "").trim() || "0";
  const withholdingRate = String(data.get("withholdingRate") ?? "").trim() || "0";
  const receivedOn = String(data.get("receivedOn") ?? "") || ethiopiaToday();
  const certificateDate = String(data.get("withholdingCertificateDate") ?? "") || null;
  const certificate = String(data.get("withholdingCertificate") ?? "").trim();
  const paymentMethod = String(data.get("method") ?? "").trim();
  const reference = String(data.get("reference") ?? "").trim();

  const moneyPattern = /^\d{1,12}(?:\.\d{1,2})?$/;
  const ratePattern = /^\d{1,3}(?:\.\d{1,4})?$/;
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  if (!moneyPattern.test(cashAmount) || !moneyPattern.test(withholdingBase) || !ratePattern.test(withholdingRate)
    || Number(withholdingRate) > 100 || !/^\d{4}-\d{2}-\d{2}$/.test(receivedOn)
    || (certificateDate && !/^\d{4}-\d{2}-\d{2}$/.test(certificateDate))
    || certificate.length > 160 || paymentMethod.length > 80 || reference.length > 160) {
    redirect(withReceiptResult(returnTo, "invalid"));
  }

  const { error } = await supabase.rpc("finance_record_invoice_payment", {
    p_workspace_id: access.workspaceId,
    p_invoice_id: invoiceId,
    p_received_on: receivedOn,
    p_cash_amount: cashAmount,
    p_withholding_base: withholdingBase,
    p_withholding_rate: withholdingRate,
    p_certificate_number: certificate || null,
    p_certificate_date: certificateDate,
    p_method: paymentMethod || null,
    p_reference: reference || null,
  });
  if (error) {
    const result = error.message.includes("outstanding balance") ? "balance" : error.code === "22023" ? "invalid" : "save";
    redirect(withReceiptResult(returnTo, result));
  }
  revalidatePath("/workspace/invoices");
  revalidatePath("/workspace/finance");
  redirect(withReceiptResult(returnTo, "saved"));
}

function stringParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safeInvoiceReturnPath(value: FormDataEntryValue | null) {
  const raw = typeof value === "string" ? value : "";
  const [path, query = ""] = raw.split("?", 2);
  if (path !== "/workspace/invoices") return "/workspace/invoices";
  const requested = new URLSearchParams(query);
  const safe = new URLSearchParams();
  const search = requested.get("q")?.slice(0, 120);
  const status = requested.get("status") ?? "";
  const page = requested.get("page") ?? "";
  if (search) safe.set("q", search);
  if (statuses.includes(status as (typeof statuses)[number])) safe.set("status", status);
  if (/^[1-9]\d{0,5}$/.test(page)) safe.set("page", page);
  return `${path}${safe.size ? `?${safe.toString()}` : ""}`;
}

function withReceiptResult(path: string, result: string) {
  return `${path}${path.includes("?") ? "&" : "?"}receipt=${encodeURIComponent(result)}`;
}

function InvoiceForm({
  action,
  customers,
  projects,
  workspace,
  invoice,
  submitLabel,
}: {
  action: (data: FormData) => void | Promise<void>;
  customers: Array<{ id: string; name: string }>;
  projects: Array<{ id: string; name: string; project_code: string | null }>;
  workspace: { tin?: string | null; vat_registration_number?: string | null } | null;
  invoice?: {
    description: string;
    customer_id: string | null;
    project_id: string | null;
    issued_on: string;
    due_on: string | null;
    subtotal: number;
    vat_rate: number;
    tax_inclusive: boolean;
    supplier_tin: string | null;
    supplier_vat_registration_number: string | null;
    customer_tin: string | null;
    customer_vat_registration_number: string | null;
    payment_terms: string | null;
    place_of_supply: string | null;
  };
  submitLabel: string;
}) {
  return <form action={action} className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
    <div className="lg:col-span-2"><FieldLabel htmlFor="invoice-description">Service / deliverable</FieldLabel><Input id="invoice-description" name="description" defaultValue={invoice?.description ?? ""} required/></div>
    <div><FieldLabel htmlFor="invoice-customer">Customer</FieldLabel><select id="invoice-customer" name="customerId" defaultValue={invoice?.customer_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Customer to be assigned</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div>
    <div><FieldLabel htmlFor="invoice-project">Project</FieldLabel><select id="invoice-project" name="projectId" defaultValue={invoice?.project_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No project linked</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.project_code ? ` · ${project.project_code}` : ""}</option>)}</select></div>
    <div><FieldLabel htmlFor="invoice-amount">Amount {invoice?.tax_inclusive ? "including VAT" : "before VAT"} (ETB)</FieldLabel><Input id="invoice-amount" defaultValue={invoice ? invoice.tax_inclusive ? invoice.subtotal + Number(invoice.vat_rate ? invoice.subtotal * invoice.vat_rate / 100 : 0) : invoice.subtotal : ""} min="0.01" name="amount" required step="0.01" type="number"/></div>
    <div><FieldLabel htmlFor="invoice-vat">VAT rate (%)</FieldLabel><Input id="invoice-vat" defaultValue={invoice?.vat_rate ?? 15} min="0" max="100" name="vatRate" required step="0.01" type="number"/></div>
    <div className="flex items-end pb-2"><label className="flex items-center gap-2 text-sm text-[var(--betanor-text)]"><input defaultChecked={invoice?.tax_inclusive ?? false} name="taxInclusive" type="checkbox"/> Amount includes VAT</label></div>
    <div><FieldLabel htmlFor="invoice-issued">Issue date</FieldLabel><Input id="invoice-issued" defaultValue={invoice?.issued_on ?? new Date().toISOString().slice(0, 10)} name="issuedOn" required type="date"/></div>
    <div><FieldLabel htmlFor="invoice-due">Due date</FieldLabel><Input id="invoice-due" defaultValue={invoice?.due_on ?? ""} name="dueOn" type="date"/></div>
    <div><FieldLabel htmlFor="invoice-payment-terms">Payment terms</FieldLabel><Input id="invoice-payment-terms" defaultValue={invoice?.payment_terms ?? ""} name="paymentTerms"/></div>
    <div><FieldLabel htmlFor="invoice-place">Place of supply</FieldLabel><Input id="invoice-place" defaultValue={invoice?.place_of_supply ?? "Addis Ababa, Ethiopia"} name="placeOfSupply"/></div>
    <div><FieldLabel htmlFor="invoice-supplier-tin">Betanor TIN</FieldLabel><Input id="invoice-supplier-tin" defaultValue={invoice?.supplier_tin ?? workspace?.tin ?? ""} name="supplierTin"/></div>
    <div><FieldLabel htmlFor="invoice-supplier-vat">Betanor VAT registration</FieldLabel><Input id="invoice-supplier-vat" defaultValue={invoice?.supplier_vat_registration_number ?? workspace?.vat_registration_number ?? ""} name="supplierVat"/></div>
    <div><FieldLabel htmlFor="invoice-customer-tin">Customer TIN</FieldLabel><Input id="invoice-customer-tin" defaultValue={invoice?.customer_tin ?? ""} name="customerTin"/></div>
    <div><FieldLabel htmlFor="invoice-customer-vat">Customer VAT registration</FieldLabel><Input id="invoice-customer-vat" defaultValue={invoice?.customer_vat_registration_number ?? ""} name="customerVat"/></div>
    <div className="lg:col-span-4"><Button type="submit">{submitLabel}</Button></div>
  </form>;
}

export default async function InvoicesPage({ searchParams }: PageProps<"/workspace/invoices">) {
  const params = await searchParams;
  const query = stringParam(params.q).trim();
  const rawStatus = stringParam(params.status);
  const status = statuses.find((value) => value === rawStatus) ?? "";
  const requestedPage = Number.parseInt(stringParam(params.page), 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const receiptResult = stringParam(params.receipt);
  const supabase = await createClient();
  const { workspaceId, workspace, permissions } = await resolveWorkspace(supabase);
  const canCreate = permissions.has("finance.create");
  const canApprove = permissions.has("finance.approve");
  const receiptMessage = receiptResult === "saved"
    ? "Receipt recorded against the invoice balance."
    : receiptResult === "balance"
      ? "Receipt not recorded. Cash received plus withholding is greater than the outstanding invoice balance."
      : receiptResult === "invalid"
        ? "Check the receipt date, amount, withholding rate, and reference fields. No receipt was saved."
        : receiptResult === "save"
          ? "Receipt not saved. Confirm you still have finance access and the invoice is awaiting payment, then try again."
          : null;

  const [customersResult, projectsResult, invoiceResult] = workspaceId
    ? await Promise.all([
      supabase.from("customers").select("id,name,tin,vat_registration_number").eq("workspace_id", workspaceId).order("name"),
      supabase.from("projects").select("id,name,project_code").eq("workspace_id", workspaceId).order("name"),
      (async () => {
        let request = supabase.from("invoices").select("id,invoice_number,customer_id,project_id,issued_on,due_on,subtotal,vat_rate,tax_amount,tax_inclusive,total_amount,currency_code,status,payment_terms,place_of_supply,supplier_tin,supplier_vat_registration_number,customer_tin,customer_vat_registration_number,customers(name,tin,vat_registration_number),projects(name,project_code),invoice_lines(description),payments(amount,withholding_base_amount,withholding_rate,withholding_amount,withholding_certificate_number,withholding_certificate_date,received_on,method,reference)", { count: "exact" })
          .eq("workspace_id", workspaceId).order("issued_on", { ascending: false }).order("invoice_number", { ascending: false });
        if (query) request = request.ilike("invoice_number", `%${query}%`);
        if (status) request = request.eq("status", status);
        return request.range((page - 1) * pageSize, page * pageSize - 1);
      })(),
    ])
    : [{ data: [] }, { data: [] }, { data: [], count: 0, error: null }];

  const invoices = invoiceResult.data ?? [];
  const totalInvoices = invoiceResult.count ?? 0;
  const totalPages = Math.max(Math.ceil(totalInvoices / pageSize), 1);
  const pageInvoiced = invoices.reduce((sum, invoice) => sum + Number(invoice.total_amount ?? 0), 0);
  const pageCash = invoices.reduce((sum, invoice) => sum + (invoice.payments ?? []).reduce((paymentSum, payment) => paymentSum + Number(payment.amount ?? 0), 0), 0);
  const pageWithholding = invoices.reduce((sum, invoice) => sum + (invoice.payments ?? []).reduce((paymentSum, payment) => paymentSum + Number(payment.withholding_amount ?? 0), 0), 0);
  const pageOutstanding = invoices.reduce((sum, invoice) => sum + Math.max(Number(invoice.total_amount ?? 0) - (invoice.payments ?? []).reduce((paymentSum, payment) => paymentSum + Number(payment.amount ?? 0) + Number(payment.withholding_amount ?? 0), 0), 0), 0);
  const filterParams = new URLSearchParams();
  if (query) filterParams.set("q", query);
  if (status) filterParams.set("status", status);
  filterParams.set("page", String(page));
  const filterSuffix = filterParams.toString();
  const returnTo = `/workspace/invoices?${filterSuffix}`;

  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · receivables</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Issue, evidence, collect.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Create a controlled ETB invoice linked to the customer and delivery project, preserve VAT/TIN evidence, then record bank or cash receipts against the outstanding balance.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)] hover:underline">← Finance overview</Link></div>
    {receiptMessage ? <p role={receiptResult === "saved" ? "status" : "alert"} className={`mt-5 rounded-lg border px-4 py-3 text-sm ${receiptResult === "saved" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{receiptMessage}</p> : null}
    {!workspaceId ? <Card className="mt-8 p-6">Finance access is required.</Card> : <>
      <div className="mt-8 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        <Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Invoiced · this page</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{formatEtb(pageInvoiced)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{invoices.length} of {totalInvoices} matching invoices</p></Card>
        <Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Cash received · this page</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{formatEtb(pageCash)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Receipts on the current page</p></Card>
        <Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Withheld · this page</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{formatEtb(pageWithholding)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Customer withholding certificates</p></Card>
        <Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Outstanding · this page</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{formatEtb(pageOutstanding)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">After cash and withholding</p></Card>
      </div>

      {canCreate ? <details className="mt-8 overflow-hidden rounded-xl border border-[var(--betanor-border)] bg-white shadow-[0_1px_2px_rgba(11,31,58,0.05)]"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-6"><span className="min-w-0"><span className="block text-lg font-semibold text-[var(--betanor-navy)]">Record invoice</span><span className="mt-1 block text-sm leading-5 text-[var(--betanor-muted)]">Open the form to create an ETB draft with customer, VAT, and TIN details.</span></span><span className="flex shrink-0 items-center gap-2 rounded-lg bg-[var(--betanor-navy)] px-3 py-2 text-xs font-semibold text-white sm:px-4 sm:py-2.5 sm:text-sm"><span>New draft</span><span aria-hidden="true" className="text-base leading-none">⌄</span></span></summary><div className="border-t border-[var(--betanor-border)] p-4 sm:p-6"><p className="text-xs leading-5 text-[var(--betanor-muted)]">The default VAT suggestion is 15%; confirm the applicable Ethiopian tax treatment with your tax adviser before issue. This record is not a substitute for an approved fiscal device or statutory tax invoice.</p><InvoiceForm action={createInvoice} customers={customersResult.data ?? []} projects={projectsResult.data ?? []} workspace={workspace} submitLabel="Save invoice draft"/></div></details> : <Card className="mt-8 p-5 sm:p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Invoice creation is restricted</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Your role can read receivables but cannot create or record finance transactions.</p></Card>}

      <Card className="mt-8 min-w-0 overflow-hidden">
        <div className="border-b border-[var(--betanor-border)] px-5 py-4"><div className="flex items-center justify-between"><div><h2 className="font-semibold text-[var(--betanor-navy)]">All invoices</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Browse every matching invoice, including its receipts and withholding certificates.</p></div><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--betanor-blue)]">ETB</span></div>
          <form action="/workspace/invoices" className="mt-4 flex flex-col gap-3 sm:flex-row"><Input aria-label="Search invoice number" defaultValue={query} name="q" placeholder="Search invoice number"/><select aria-label="Filter by status" name="status" defaultValue={status} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}</select><Button type="submit" variant="secondary">Search</Button>{query || status ? <Link className="self-center text-sm font-semibold text-[var(--betanor-blue)] hover:underline" href="/workspace/invoices">Clear</Link> : null}</form>
        </div>
        {invoices.length ? <div className="divide-y divide-[var(--betanor-border)]">{invoices.map((invoice) => {
          const payments = invoice.payments ?? [];
          const settled = payments.reduce((sum, payment) => sum + Number(payment.amount ?? 0) + Number(payment.withholding_amount ?? 0), 0);
          const balance = Math.max(Number(invoice.total_amount ?? 0) - settled, 0);
          const customer = Array.isArray(invoice.customers) ? invoice.customers[0] : invoice.customers;
          const project = Array.isArray(invoice.projects) ? invoice.projects[0] : invoice.projects;
          const line = Array.isArray(invoice.invoice_lines) ? invoice.invoice_lines[0] : invoice.invoice_lines;
          return <div key={invoice.id} className="px-5 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[var(--betanor-navy)]">{invoice.invoice_number}</p><Badge tone={financeTone(invoice.status)}>{titleCase(invoice.status)}</Badge></div><p className="mt-1 text-xs text-[var(--betanor-muted)]">{customer?.name || "Customer pending"}{project?.name ? ` · ${project.name}` : ""} · Issued {invoice.issued_on}{invoice.due_on ? ` · Due ${invoice.due_on}` : ""}</p>{line?.description ? <p className="mt-1 text-sm text-[var(--betanor-text)]">{line.description}</p> : null}<p className="mt-2 text-xs text-[var(--betanor-muted)]">Subtotal {formatEtb(invoice.subtotal)} · VAT {invoice.vat_rate}% ({formatEtb(invoice.tax_amount)}) · {invoice.tax_inclusive ? "VAT inclusive" : "VAT exclusive"}</p>
              {payments.map((payment, index) => <p key={`${payment.received_on}-${index}`} className="mt-2 text-xs text-[var(--betanor-muted)]">Receipt {payment.received_on}: cash {formatEtb(payment.amount)}{Number(payment.withholding_amount) > 0 ? ` · withheld ${formatEtb(payment.withholding_amount)} at ${payment.withholding_rate}% · certificate ${payment.withholding_certificate_number || "pending"}${payment.withholding_certificate_date ? ` (${payment.withholding_certificate_date})` : ""}` : ""}{payment.method ? ` · ${payment.method}` : ""}{payment.reference ? ` · Ref ${payment.reference}` : ""}</p>)}
            </div><div className="flex flex-wrap items-center gap-3 lg:justify-end"><div className="text-left lg:text-right"><p className="text-lg font-semibold text-[var(--betanor-navy)]">{formatEtb(invoice.total_amount)}</p><p className="text-[10px] text-[var(--betanor-muted)]">{formatEtb(balance)} outstanding</p></div><InvoiceDialogActions invoice={{id:invoice.id,invoiceNumber:invoice.invoice_number,status:invoice.status,issuedOn:invoice.issued_on,dueOn:invoice.due_on,description:line?.description ?? "",customerName:customer?.name ?? null,customerId:invoice.customer_id,customerTin:invoice.customer_tin ?? customer?.tin ?? null,customerVat:invoice.customer_vat_registration_number ?? customer?.vat_registration_number ?? null,projectName:project?.name ?? null,projectId:invoice.project_id,subtotal:Number(invoice.subtotal ?? 0),vatRate:Number(invoice.vat_rate ?? 0),taxAmount:Number(invoice.tax_amount ?? 0),taxInclusive:Boolean(invoice.tax_inclusive),totalAmount:Number(invoice.total_amount ?? 0),outstanding:balance,supplierTin:invoice.supplier_tin,supplierVat:invoice.supplier_vat_registration_number,paymentTerms:invoice.payment_terms,placeOfSupply:invoice.place_of_supply,receipts:payments.map((payment)=>({receivedOn:payment.received_on,amount:Number(payment.amount ?? 0),method:payment.method,reference:payment.reference,withholdingAmount:Number(payment.withholding_amount ?? 0),withholdingRate:Number(payment.withholding_rate ?? 0),certificateNumber:payment.withholding_certificate_number,certificateDate:payment.withholding_certificate_date}))}} customers={(customersResult.data ?? []).map((customer)=>({id:customer.id,name:customer.name}))} projects={(projectsResult.data ?? []).map((item)=>({id:item.id,name:item.name,code:item.project_code}))} workspace={{name:workspace?.name,legalName:workspace?.legal_name,address:workspace?.registered_address,tin:workspace?.tin,vat:workspace?.vat_registration_number}} canManage={canCreate} updateAction={updateInvoice.bind(null,invoice.id)} deleteAction={deleteInvoice.bind(null,invoice.id)}/>{canCreate && invoice.status === "draft" ? <form action={submitInvoice.bind(null, invoice.id)}><Button size="sm" type="submit">Submit</Button></form> : null}{canApprove && (invoice.status === "submitted" || invoice.status === "in_review") ? <form action={approveInvoice.bind(null, invoice.id)}><Button size="sm" type="submit">Approve</Button></form> : null}</div></div>
            {canCreate && ["submitted", "in_review", "approved"].includes(invoice.status) && balance > 0 ? <details className="mt-4 rounded-lg bg-slate-50 p-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[var(--betanor-navy)]"><span>Record receipt</span><span className="text-xs font-normal text-[var(--betanor-muted)]">{payments.length} receipt{payments.length === 1 ? "" : "s"} · {formatEtb(balance)} remaining</span></summary><p className="mt-3 text-xs leading-5 text-[var(--betanor-muted)]">Add one or more partial receipts. Cash received plus withholding in each entry cannot exceed the remaining invoice amount.</p><form action={recordPayment.bind(null, invoice.id)} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><input type="hidden" name="returnTo" value={returnTo}/><div><FieldLabel htmlFor={`receipt-cash-${invoice.id}`}>Cash received (ETB)</FieldLabel><Input id={`receipt-cash-${invoice.id}`} min="0" name="amount" placeholder="0.00" step="0.01" type="number"/></div><div><FieldLabel htmlFor={`receipt-date-${invoice.id}`}>Receipt date</FieldLabel><Input id={`receipt-date-${invoice.id}`} defaultValue={ethiopiaToday()} name="receivedOn" type="date"/></div><div><FieldLabel htmlFor={`receipt-method-${invoice.id}`}>Payment method</FieldLabel><Input id={`receipt-method-${invoice.id}`} name="method" placeholder="Bank transfer or cash"/></div><div><FieldLabel htmlFor={`receipt-reference-${invoice.id}`}>Bank reference</FieldLabel><Input id={`receipt-reference-${invoice.id}`} name="reference" placeholder="Bank slip / reference"/></div><div><FieldLabel htmlFor={`receipt-wht-base-${invoice.id}`}>Withholding base (ETB)</FieldLabel><Input id={`receipt-wht-base-${invoice.id}`} min="0" name="withholdingBase" placeholder="0.00" step="0.01" type="number"/></div><div><FieldLabel htmlFor={`receipt-wht-rate-${invoice.id}`}>Withholding rate (%)</FieldLabel><Input id={`receipt-wht-rate-${invoice.id}`} min="0" max="100" name="withholdingRate" placeholder="0" step="0.01" type="number"/></div><div><FieldLabel htmlFor={`receipt-wht-cert-${invoice.id}`}>Withholding certificate no.</FieldLabel><Input id={`receipt-wht-cert-${invoice.id}`} name="withholdingCertificate" placeholder="Certificate number"/></div><div><FieldLabel htmlFor={`receipt-wht-date-${invoice.id}`}>Certificate date</FieldLabel><Input id={`receipt-wht-date-${invoice.id}`} name="withholdingCertificateDate" type="date"/></div><p className="self-center text-xs text-[var(--betanor-muted)]">Withheld amount = taxable base × rate. Keep the certificate for reconciliation.</p><div className="flex items-center justify-end"><Button size="sm" type="submit">Save receipt</Button></div></form></details> : null}
          </div>;
        })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No invoices match this view.</p>}
        {totalInvoices > 0 ? <div className="flex flex-col items-center justify-between gap-3 border-t border-[var(--betanor-border)] px-5 py-4 text-sm sm:flex-row"><p className="text-xs text-[var(--betanor-muted)]">Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalInvoices)} of {totalInvoices} invoices</p><div className="flex gap-2">{page > 1 ? <Link className="rounded-lg border border-[var(--betanor-border)] px-3 py-2 font-semibold text-[var(--betanor-text)]" href={`/workspace/invoices?${filterSuffix ? `${filterSuffix}&` : ""}page=${page - 1}`}>Previous</Link> : null}<span className="self-center text-xs text-[var(--betanor-muted)]">Page {Math.min(page, totalPages)} of {totalPages}</span>{page < totalPages ? <Link className="rounded-lg border border-[var(--betanor-border)] px-3 py-2 font-semibold text-[var(--betanor-text)]" href={`/workspace/invoices?${filterSuffix ? `${filterSuffix}&` : ""}page=${page + 1}`}>Next</Link> : null}</div></div> : null}
      </Card>
    </>}
  </main>;
}
