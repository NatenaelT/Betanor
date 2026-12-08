import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatEtb, financeTone, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

type FinanceSummary = {
  fiscal_year: number;
  fiscal_start_month: number;
  fiscal_start_day: number;
  default_vat_rate: number;
  default_payment_terms_days: number;
  invoiced: number;
  received: number;
  cash_collected: number;
  customer_withholding: number;
  outstanding: number;
  overdue_count: number;
  overdue_amount: number;
  supplier_withholding: number;
  approved_expense_count: number;
  month_spend: number;
  pending_expense_count: number;
  pending_expense_total: number;
  planned: number;
  actual_spend: number;
  vat_collected: number;
  period_vat: number;
  collection_rate: number | null;
  aging: Array<{ name: string; amount: number; invoice_count: number }>;
  latest_invoices: Array<{
    id: string;
    invoice_number: string;
    issued_on: string;
    due_on: string | null;
    status: string;
    customer_name: string | null;
    outstanding: number;
  }>;
};

function Metric({ label, value, detail, href }: { label: string; value: string; detail: string; href: string }) {
  return <Link href={href} className="group min-w-0 rounded-xl border border-[var(--betanor-border)] bg-white p-4 shadow-[0_1px_2px_rgba(11,31,58,0.05)] transition hover:-translate-y-0.5 hover:border-[var(--betanor-blue)] sm:p-5"><p className="text-xs font-semibold tracking-[0.12em] text-[var(--betanor-muted)] uppercase">{label}</p><p className="mt-3 break-words text-xl font-semibold tabular-nums tracking-tight text-[var(--betanor-navy)] sm:text-2xl">{value}</p><p className="mt-2 text-xs leading-5 text-[var(--betanor-muted)] group-hover:text-[var(--betanor-blue)]">{detail} →</p></Link>;
}

function PanelLink({ href, title, detail, value }: { href: string; title: string; detail: string; value: string }) {
  return <Link href={href} className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-3 transition hover:bg-blue-50 sm:px-4"><span className="min-w-0"><span className="block text-sm font-semibold text-[var(--betanor-navy)]">{title}</span><span className="mt-1 block text-xs leading-5 text-[var(--betanor-muted)]">{detail}</span></span><span className="shrink-0 break-words text-right text-sm font-semibold text-[var(--betanor-blue)]">{value}</span></Link>;
}

function ethiopianDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export default async function FinancePage() {
  const supabase = await createClient();
  const { workspaceId, workspace, permissions } = await resolveWorkspace(supabase);
  const canRead = permissions.has("finance.read");
  const canManagePolicy = permissions.has("settings.manage") || (permissions.has("finance.create") && permissions.has("finance.approve"));
  const today = ethiopianDate(new Date());
  const summaryResult = workspaceId && canRead
    ? await supabase.rpc("finance_dashboard_summary", { p_workspace_id: workspaceId, p_today: today })
    : { data: null, error: null };
  const summary = summaryResult.data as unknown as FinanceSummary | null;
  const financeError = summaryResult.error;
  const currency = workspace?.currency_code || "ETB";
  const money = (value: number) => currency === "ETB" ? formatEtb(value) : new Intl.NumberFormat("en-ET", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div className="min-w-0"><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · Ethiopia</p><h1 className="mt-3 text-2xl font-semibold tracking-tight text-[var(--betanor-navy)] sm:text-3xl">Finance control centre</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Receivables, collections, expense controls, budgets, and VAT evidence for {workspace?.name || "your workspace"}.</p>{summary ? <p className="mt-2 text-xs font-medium leading-5 text-[var(--betanor-muted)]">Fiscal year {summary.fiscal_year}/{summary.fiscal_year + 1} · configured start {summary.fiscal_start_month}/{summary.fiscal_start_day} · {currency} reporting currency · As of {today}</p> : null}</div><div className="flex flex-wrap gap-2">{permissions.has("expense.request") || permissions.has("finance.create") ? <Link href="/workspace/expenses" className="rounded-lg bg-[var(--betanor-navy)] px-4 py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[var(--betanor-blue)]">New expense</Link> : null}{permissions.has("finance.create") ? <Link href="/workspace/invoices" className="rounded-lg border border-[var(--betanor-border)] bg-white px-4 py-2.5 text-center text-sm font-semibold text-[var(--betanor-navy)] transition hover:border-[var(--betanor-blue)]">Create invoice</Link> : null}{canManagePolicy ? <Link href="/workspace/finance/settings" className="rounded-lg border border-[var(--betanor-border)] bg-white px-4 py-2.5 text-center text-sm font-semibold text-[var(--betanor-navy)] transition hover:border-[var(--betanor-blue)]">Finance settings</Link> : null}</div></div>
    {!workspaceId || !canRead ? <Card className="mt-8 p-5 sm:p-6"><h2 className="font-semibold text-[var(--betanor-navy)]">Finance access is required</h2><p className="mt-2 text-sm text-[var(--betanor-muted)]">Ask an administrator to assign finance access to your account.</p></Card> : <>
      {financeError ? <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-900">Finance analysis could not be loaded. Refresh the page or contact your administrator if the problem continues.</div> : null}
      {summary ? <>
        <section aria-label="Finance performance" className="mt-7 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7"><Metric label="Receivables" value={money(summary.outstanding)} detail={`${summary.overdue_count} overdue invoices`} href="/workspace/invoices"/><Metric label="Cash received" value={money(summary.cash_collected)} detail="Bank and cash receipts" href="/workspace/invoices"/><Metric label="Customer withholding" value={money(summary.customer_withholding)} detail="Certificate-backed credits" href="/workspace/invoices"/><Metric label="Supplier withholding" value={money(summary.supplier_withholding)} detail="Recorded on approved vendor costs · fiscal year" href="/workspace/expenses"/><Metric label="Approved spend · month" value={money(summary.month_spend)} detail={`${summary.approved_expense_count} approved expenses this fiscal year`} href="/workspace/expenses"/><Metric label="Awaiting approval" value={String(summary.pending_expense_count)} detail={`${money(summary.pending_expense_total)} in review`} href="/workspace/expenses"/><Metric label={`Budget · FY ${summary.fiscal_year}`} value={money(summary.planned)} detail={`${money(summary.actual_spend)} approved spend`} href="/workspace/budgets"/></section>
        <div className="mt-6 grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
          <Card className="min-w-0 overflow-hidden"><div className="flex flex-col justify-between gap-3 border-b border-[var(--betanor-border)] px-4 py-4 sm:flex-row sm:items-center sm:px-5"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Receivables aging</h2><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Outstanding invoice balances grouped by due date.</p></div><Link href="/workspace/invoices" className="shrink-0 text-xs font-semibold text-[var(--betanor-blue)] hover:underline">Open ledger →</Link></div><div className="grid grid-cols-1 gap-3 p-4 min-[420px]:grid-cols-2 sm:p-5 2xl:grid-cols-4">{summary.aging.map((bucket) => <div key={bucket.name} className="min-w-0 rounded-lg border border-[var(--betanor-border)] p-3 sm:p-4"><p className="text-xs font-medium text-[var(--betanor-muted)]">{bucket.name}</p><p className="mt-2 break-words text-base font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-lg">{money(bucket.amount)}</p><p className="mt-1 text-[10px] text-[var(--betanor-muted)]">{bucket.invoice_count} invoice{bucket.invoice_count === 1 ? "" : "s"}</p></div>)}</div><div className="divide-y divide-[var(--betanor-border)] border-t border-[var(--betanor-border)]">{summary.latest_invoices.length ? summary.latest_invoices.map((invoice) => <div key={invoice.id} className="flex min-w-0 flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-5"><div className="min-w-0"><p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--betanor-navy)]">{invoice.invoice_number}<Badge tone={invoice.due_on && invoice.due_on < today && invoice.outstanding > 0 ? "warning" : financeTone(invoice.status)}>{invoice.due_on && invoice.due_on < today && invoice.outstanding > 0 ? "Overdue" : titleCase(invoice.status)}</Badge></p><p className="mt-1 break-words text-xs text-[var(--betanor-muted)]">{invoice.customer_name || "Customer pending"} · Due {invoice.due_on || "on receipt"}</p></div><p className="text-sm font-semibold tabular-nums text-[var(--betanor-navy)]">{money(invoice.outstanding)}</p></div>) : <p className="px-4 py-8 text-sm text-[var(--betanor-muted)] sm:px-5">No issued invoices to report.</p>}</div></Card>
          <Card className="min-w-0 p-4 sm:p-5"><div className="flex items-start justify-between gap-4"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Finance operations</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Priority queues and compliance evidence</p></div><span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--betanor-blue)]">{currency}</span></div><div className="mt-5 space-y-3"><PanelLink href="/workspace/finance/ledger" title="Journal & ledger" detail="Chart of accounts and balanced journal entries" value="Open"/><PanelLink href="/workspace/expenses" title="Expense review" detail="Requests awaiting a finance decision" value={String(summary.pending_expense_count)}/><PanelLink href="/workspace/budgets" title="Budget variance" detail="Approved spend less approved plan" value={money(summary.actual_spend - summary.planned)}/><PanelLink href="/workspace/invoices" title="Overdue collection" detail="Invoices past their due date" value={money(summary.overdue_amount)}/><PanelLink href="/workspace/invoices" title="Customer withholding" detail="Certificate-backed receivable credits" value={money(summary.customer_withholding)}/><PanelLink href="/workspace/expenses" title="Supplier withholding" detail="Withholding recorded on approved costs · fiscal year" value={money(summary.supplier_withholding)}/><PanelLink href="/workspace/invoices" title="VAT evidence" detail="VAT on issued invoices · all time" value={money(summary.vat_collected)}/></div><div className="mt-5 rounded-lg border border-blue-100 bg-blue-50/60 p-4"><p className="text-xs font-semibold text-[var(--betanor-navy)]">Configured finance policy</p><p className="mt-2 text-xs leading-5 text-[var(--betanor-muted)]">Default VAT {summary.default_vat_rate}% · payment terms {summary.default_payment_terms_days} days · fiscal year starts {summary.fiscal_start_month}/{summary.fiscal_start_day}.</p><p className="mt-2 text-[10px] leading-4 text-[var(--betanor-muted)]">Tax totals reflect finance records in this system and are operational summaries, not filed tax returns.</p></div></Card>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3"><Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Fiscal year VAT</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{money(summary.period_vat)}</p><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Tax amount recorded on issued invoices since fiscal-year start</p></Card><Card className="min-w-0 p-4 sm:p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Budget remaining</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{money(summary.planned - summary.actual_spend)}</p><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Directional view from approved budgets and approved expenses</p></Card><Card className="min-w-0 p-4 sm:p-5 md:col-span-2 xl:col-span-1"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Collection rate</p><p className="mt-2 break-words text-xl font-semibold tabular-nums text-[var(--betanor-navy)] sm:text-2xl">{summary.collection_rate === null ? "—" : `${summary.collection_rate}%`}</p><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Recorded receipts divided by issued invoice totals</p></Card></div>
      </> : !financeError ? <Card className="mt-6 p-5 text-sm text-[var(--betanor-muted)]">Finance analysis is unavailable for this workspace.</Card> : null}
    </>}</main>;
}
