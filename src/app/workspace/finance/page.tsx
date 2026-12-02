import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatEtb, financeTone, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

function Metric({ label, value, detail, href }: { label: string; value: string; detail: string; href: string }) {
  return <Link href={href} className="group rounded-xl border border-[var(--betanor-border)] bg-white p-5 shadow-[0_1px_2px_rgba(11,31,58,0.05)] transition hover:-translate-y-0.5 hover:border-[var(--betanor-blue)]"><p className="text-xs font-semibold tracking-[0.12em] text-[var(--betanor-muted)] uppercase">{label}</p><p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--betanor-navy)]">{value}</p><p className="mt-2 text-xs text-[var(--betanor-muted)] group-hover:text-[var(--betanor-blue)]">{detail} →</p></Link>;
}

function PanelLink({ href, title, detail, value }: { href: string; title: string; detail: string; value: string }) {
  return <Link href={href} className="flex items-center justify-between gap-4 rounded-lg bg-slate-50 px-4 py-3 hover:bg-blue-50"><span><span className="block text-sm font-semibold text-[var(--betanor-navy)]">{title}</span><span className="mt-1 block text-xs text-[var(--betanor-muted)]">{detail}</span></span><span className="shrink-0 text-sm font-semibold text-[var(--betanor-blue)]">{value}</span></Link>;
}

export default async function FinancePage() {
  const supabase = await createClient();
  const { workspaceId, workspace, permissions } = await resolveWorkspace(supabase);
  const [invoicesResult, expensesResult, budgetsResult, settingsResult] = workspaceId
    ? await Promise.all([
      supabase.from("invoices").select("id,invoice_number,total_amount,subtotal,tax_amount,status,issued_on,due_on,currency_code,customers(name),projects(name),payments(amount,withholding_amount,received_on)").eq("workspace_id", workspaceId).order("issued_on", { ascending: false }).limit(200),
      supabase.from("expenses").select("id,expense_number,amount,status,expense_date,description,currency_code,withholding_amount,projects(name),finance_categories(name)").eq("workspace_id", workspaceId).order("expense_date", { ascending: false }).limit(200),
      supabase.from("budgets").select("id,fiscal_year,planned_amount,status,departments(name),projects(name),finance_categories(name)").eq("workspace_id", workspaceId).order("fiscal_year", { ascending: false }).limit(200),
      supabase.from("workspace_finance_settings").select("default_vat_rate,default_payment_terms_days,fiscal_year_start_month").eq("workspace_id", workspaceId).maybeSingle(),
    ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: null, error: null }];
  const invoices = invoicesResult.data ?? [];
  const expenses = expensesResult.data ?? [];
  const budgets = budgetsResult.data ?? [];
  const settings = settingsResult.data;
  const today = new Date().toISOString().slice(0, 10);
  const dayOffset = (days: number) => { const date = new Date(`${today}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - days); return date.toISOString().slice(0, 10); };
  const thirtyDaysAgo = dayOffset(30);
  const sixtyDaysAgo = dayOffset(60);
  const monthStart = `${today.slice(0, 7)}-01`;
  const cashReceivedFor = (invoice: (typeof invoices)[number]) => (invoice.payments ?? []).reduce((sum, payment) => sum + Number(payment.amount ?? 0), 0);
  const withheldFor = (invoice: (typeof invoices)[number]) => (invoice.payments ?? []).reduce((sum, payment) => sum + Number(payment.withholding_amount ?? 0), 0);
  const receivedFor = (invoice: (typeof invoices)[number]) => cashReceivedFor(invoice) + withheldFor(invoice);
  const invoiceTotal = (invoice: (typeof invoices)[number]) => Number(invoice.total_amount ?? 0);
  const outstandingFor = (invoice: (typeof invoices)[number]) => Math.max(invoiceTotal(invoice) - receivedFor(invoice), 0);
  const postedInvoices = invoices.filter((invoice) => invoice.status !== "draft" && invoice.status !== "cancelled");
  const invoiced = postedInvoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const received = postedInvoices.reduce((sum, invoice) => sum + receivedFor(invoice), 0);
  const customerWithholding = postedInvoices.reduce((sum, invoice) => sum + withheldFor(invoice), 0);
  const cashCollected = postedInvoices.reduce((sum, invoice) => sum + cashReceivedFor(invoice), 0);
  const outstanding = postedInvoices.reduce((sum, invoice) => sum + outstandingFor(invoice), 0);
  const overdueInvoices = postedInvoices.filter((invoice) => invoice.due_on && invoice.due_on < today && outstandingFor(invoice) > 0);
  const aging = [
    { name: "Current", invoices: postedInvoices.filter((invoice) => !invoice.due_on || invoice.due_on >= today) },
    { name: "1–30 days", invoices: postedInvoices.filter((invoice) => invoice.due_on && invoice.due_on < today && invoice.due_on >= thirtyDaysAgo) },
    { name: "31–60 days", invoices: postedInvoices.filter((invoice) => invoice.due_on && invoice.due_on < thirtyDaysAgo && invoice.due_on >= sixtyDaysAgo) },
    { name: "Over 60 days", invoices: postedInvoices.filter((invoice) => invoice.due_on && invoice.due_on < sixtyDaysAgo) },
  ];
  const approvedExpenses = expenses.filter((expense) => expense.status === "approved");
  const supplierWithholding = approvedExpenses.reduce((sum, expense) => sum + Number(expense.withholding_amount ?? 0), 0);
  const pendingExpenses = expenses.filter((expense) => ["submitted", "in_review"].includes(expense.status));
  const monthSpend = approvedExpenses.filter((expense) => expense.expense_date >= monthStart && expense.expense_date <= today).reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
  const fiscalStartMonth = Math.min(Math.max(Number(settings?.fiscal_year_start_month ?? 7), 1), 12);
  const now = new Date();
  const fiscalYear = now.getMonth() + 1 >= fiscalStartMonth ? now.getFullYear() : now.getFullYear() - 1;
  const fiscalBudgets = budgets.filter((budget) => budget.fiscal_year === fiscalYear);
  const planned = fiscalBudgets.reduce((sum, budget) => sum + Number(budget.planned_amount ?? 0), 0);
  const actualSpend = approvedExpenses.reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
  const vatCollected = postedInvoices.reduce((sum, invoice) => sum + Number(invoice.tax_amount ?? 0), 0);
  const periodVat = postedInvoices.filter((invoice) => invoice.issued_on >= `${fiscalYear}-${String(fiscalStartMonth).padStart(2, "0")}-01`).reduce((sum, invoice) => sum + Number(invoice.tax_amount ?? 0), 0);
  const financeError = [invoicesResult.error, expensesResult.error, budgetsResult.error].find(Boolean);
  const currency = workspace?.currency_code || "ETB";
  const money = (value: number) => currency === "ETB" ? formatEtb(value) : new Intl.NumberFormat("en-ET", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  const latestInvoices = [...postedInvoices].sort((a, b) => String(b.issued_on).localeCompare(String(a.issued_on))).slice(0, 6);

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · Ethiopia</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Finance control centre</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Receivables, collections, expense controls, budgets, and VAT evidence for {workspace?.name || "your workspace"}.</p><p className="mt-2 text-xs font-medium text-[var(--betanor-muted)]">Ethiopian fiscal year {fiscalYear}/{fiscalYear + 1} · {currency} reporting currency · As of {today}</p></div><div className="flex flex-wrap gap-2">{permissions.has("expense.request") || permissions.has("finance.create") ? <Link href="/workspace/expenses" className="rounded-lg bg-[var(--betanor-navy)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--betanor-blue)]">New expense</Link> : null}{permissions.has("finance.create") ? <Link href="/workspace/invoices" className="rounded-lg border border-[var(--betanor-border)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--betanor-navy)] hover:border-[var(--betanor-blue)]">Create invoice</Link> : null}</div></div>
    {!workspaceId ? <Card className="mt-8 p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Finance access is required</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Ask an administrator to assign finance access to your account.</p></Card> : <>
      {financeError ? <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Some finance records could not be loaded. The panels below show the records your role can access.</div> : null}
      <section aria-label="Finance performance" className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-7"><Metric label="Receivables" value={money(outstanding)} detail={`${overdueInvoices.length} overdue invoices`} href="/workspace/invoices"/><Metric label="Cash received" value={money(cashCollected)} detail="Bank and cash receipts" href="/workspace/invoices"/><Metric label="Customer withholding" value={money(customerWithholding)} detail="Certificate-backed credits" href="/workspace/invoices"/><Metric label="Supplier withholding" value={money(supplierWithholding)} detail="Recorded on approved vendor costs" href="/workspace/expenses"/><Metric label="Approved spend · month" value={money(monthSpend)} detail={`${approvedExpenses.length} approved expense records`} href="/workspace/expenses"/><Metric label="Awaiting approval" value={String(pendingExpenses.length)} detail={`${money(pendingExpenses.reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0))} in review`} href="/workspace/expenses"/><Metric label={`Budget · FY ${fiscalYear}`} value={money(planned)} detail={`${money(actualSpend)} approved spend`} href="/workspace/budgets"/></section>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_.8fr]">
        <Card className="overflow-hidden"><div className="flex items-center justify-between border-b border-[var(--betanor-border)] px-5 py-4"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Receivables aging</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Outstanding invoice balances grouped by due date.</p></div><Link href="/workspace/invoices" className="text-xs font-semibold text-[var(--betanor-blue)] hover:underline">Open ledger →</Link></div><div className="grid grid-cols-2 gap-3 p-5 lg:grid-cols-4">{aging.map((bucket) => { const amount = bucket.invoices.reduce((sum, invoice) => sum + outstandingFor(invoice), 0); return <div key={bucket.name} className="rounded-lg border border-[var(--betanor-border)] p-4"><p className="text-xs font-medium text-[var(--betanor-muted)]">{bucket.name}</p><p className="mt-2 text-lg font-semibold text-[var(--betanor-navy)]">{money(amount)}</p><p className="mt-1 text-[10px] text-[var(--betanor-muted)]">{bucket.invoices.length} invoice{bucket.invoices.length === 1 ? "" : "s"}</p></div>; })}</div><div className="divide-y divide-[var(--betanor-border)] border-t border-[var(--betanor-border)]">{latestInvoices.length ? latestInvoices.map((invoice) => <div key={invoice.id} className="flex flex-col justify-between gap-2 px-5 py-3 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{invoice.invoice_number} <Badge tone={invoice.due_on && invoice.due_on < today && outstandingFor(invoice) > 0 ? "warning" : financeTone(invoice.status)}>{invoice.due_on && invoice.due_on < today && outstandingFor(invoice) > 0 ? "Overdue" : titleCase(invoice.status)}</Badge></p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{invoice.customers?.[0]?.name || "Customer pending"} · Due {invoice.due_on || "on receipt"}</p></div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{money(outstandingFor(invoice))}</p></div>) : <p className="px-5 py-8 text-sm text-[var(--betanor-muted)]">No issued invoices to report.</p>}</div></Card>
        <Card className="p-5"><div className="flex items-start justify-between gap-4"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Finance operations</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Priority queues and compliance evidence</p></div><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--betanor-blue)]">{currency}</span></div><div className="mt-5 space-y-3"><PanelLink href="/workspace/finance/ledger" title="Journal & ledger" detail="Chart of accounts and balanced journal entries" value="Open"/><PanelLink href="/workspace/expenses" title="Expense review" detail="Requests awaiting a finance decision" value={String(pendingExpenses.length)}/><PanelLink href="/workspace/budgets" title="Budget variance" detail="Approved spend less plan" value={money(actualSpend - planned)}/><PanelLink href="/workspace/invoices" title="Overdue collection" detail="Invoices past their due date" value={money(overdueInvoices.reduce((sum, invoice) => sum + outstandingFor(invoice), 0))}/><PanelLink href="/workspace/invoices" title="Customer withholding" detail="Certificate-backed receivable credits" value={money(customerWithholding)}/><PanelLink href="/workspace/expenses" title="Supplier withholding" detail="Withholding recorded on approved costs" value={money(supplierWithholding)}/><PanelLink href="/workspace/invoices" title="VAT evidence" detail="VAT on issued invoices · all time" value={money(vatCollected)}/></div><div className="mt-5 rounded-lg border border-blue-100 bg-blue-50/60 p-4"><p className="text-xs font-semibold text-[var(--betanor-navy)]">Configured finance policy</p><p className="mt-2 text-xs leading-5 text-[var(--betanor-muted)]">Default VAT {settings?.default_vat_rate ?? 15}% · payment terms {settings?.default_payment_terms_days ?? 30} days · fiscal year starts month {fiscalStartMonth}.</p><p className="mt-2 text-[10px] leading-4 text-[var(--betanor-muted)]">Tax totals reflect finance records in this system and are operational summaries, not filed tax returns.</p></div></Card>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3"><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Fiscal year VAT</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{money(periodVat)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Tax amount recorded on issued invoices since fiscal-year start</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Budget remaining</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{money(planned - actualSpend)}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Directional view from approved budgets and approved expenses</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Collection rate</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{invoiced > 0 ? `${Math.round(received / invoiced * 100)}%` : "—"}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Recorded receipts divided by issued invoice totals</p></Card></div>
    </>}</main>;
}
