import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

function numberField(data: FormData, key: string) {
  const raw = String(data.get(key) ?? "").trim();
  return raw && /^\d+(?:\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
}

async function saveFinancePolicy(data: FormData) {
  "use server";
  const workspaceId = String(data.get("workspaceId") ?? "");
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const canManage = access.permissions.has("settings.manage") || (access.permissions.has("finance.create") && access.permissions.has("finance.approve"));
  if (!workspaceId || access.workspaceId !== workspaceId || !canManage) return;

  const vatRate = numberField(data, "vatRate");
  const termsDays = numberField(data, "termsDays");
  const fiscalMonth = numberField(data, "fiscalMonth");
  const fiscalDay = numberField(data, "fiscalDay");
  const expenseThreshold = numberField(data, "expenseThreshold");
  const invoiceThreshold = numberField(data, "invoiceThreshold");
  const daysInStartMonth = Number.isInteger(fiscalMonth) && fiscalMonth >= 1 && fiscalMonth <= 12
    ? new Date(2001, fiscalMonth, 0).getDate()
    : 0;
  if (
    !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100
    || !Number.isInteger(termsDays) || termsDays < 0 || termsDays > 365
    || !Number.isInteger(fiscalMonth) || fiscalMonth < 1 || fiscalMonth > 12
    || !Number.isInteger(fiscalDay) || fiscalDay < 1 || fiscalDay > daysInStartMonth
    || !Number.isFinite(expenseThreshold) || expenseThreshold < 0 || expenseThreshold > 999_999_999_999.99
    || !Number.isFinite(invoiceThreshold) || invoiceThreshold < 0 || invoiceThreshold > 999_999_999_999.99
  ) redirect("/workspace/finance/settings?error=invalid");

  const { error } = await supabase.from("workspace_finance_settings").upsert({
    workspace_id: workspaceId,
    default_vat_rate: vatRate,
    default_payment_terms_days: termsDays,
    fiscal_year_start_month: fiscalMonth,
    fiscal_year_start_day: fiscalDay,
    expense_approval_threshold: expenseThreshold,
    invoice_approval_threshold: invoiceThreshold,
  }, { onConflict: "workspace_id" });
  if (error) redirect("/workspace/finance/settings?error=save");
  revalidatePath("/workspace/finance/settings");
  revalidatePath("/workspace/finance");
  revalidatePath("/workspace/budgets");
  revalidatePath("/workspace/invoices");
  revalidatePath("/workspace/admin/settings");
  redirect("/workspace/finance/settings?saved=1");
}

export default async function FinanceSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const workspaceId = access.workspaceId;
  const canManage = access.permissions.has("settings.manage") || (access.permissions.has("finance.create") && access.permissions.has("finance.approve"));
  const canView = access.permissions.has("settings.manage") || access.permissions.has("finance.read") || access.permissions.has("finance.create");
  const settingsResult = workspaceId && canView
    ? await supabase.from("workspace_finance_settings").select("default_vat_rate,default_payment_terms_days,fiscal_year_start_month,fiscal_year_start_day,expense_approval_threshold,invoice_approval_threshold").eq("workspace_id", workspaceId).maybeSingle()
    : { data: null };
  const settings = settingsResult.data;
  const errorMessage = params.error === "invalid"
    ? "Check the values: fiscal date must exist, VAT must be 0–100%, terms 0–365 days, and approval limits must be zero or more."
    : params.error === "save"
      ? "Finance policy was not saved. Refresh and try again."
      : null;

  return <main className="mx-auto max-w-5xl px-5 py-8 sm:px-6 lg:px-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · policy</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Finance settings</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Set the finance defaults and approval thresholds used by invoices, budgets, and finance reporting.</p></div>
      <Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)]">← Finance dashboard</Link>
    </div>
    {params.saved ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Finance policy saved.</p> : null}
    {errorMessage ? <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{errorMessage}</p> : null}
    {!workspaceId || !canView ? <Card className="mt-8 p-6">Finance access is required.</Card> : !canManage ? <Card className="mt-8 p-6">Only the Finance Manager or a system settings administrator can change finance policy.</Card> : <Card className="mt-7 p-5 sm:p-7">
      <p className="text-sm leading-6 text-[var(--betanor-muted)]">The federal Ethiopian fiscal year commonly runs from July 8 through July 7. The default below is configurable for an organization with a different approved reporting year. The VAT default is an invoicing setting; confirm tax treatment against the rules that apply to each transaction.</p>
      <form action={saveFinancePolicy} className="mt-6 grid gap-5 sm:grid-cols-2">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <div><FieldLabel required htmlFor="finance-vat-rate">Default VAT rate (%)</FieldLabel><Input id="finance-vat-rate" name="vatRate" type="number" min="0" max="100" step="0.01" defaultValue={settings?.default_vat_rate ?? 15} required /></div>
        <div><FieldLabel required htmlFor="finance-terms-days">Default payment terms (days)</FieldLabel><Input id="finance-terms-days" name="termsDays" type="number" min="0" max="365" defaultValue={settings?.default_payment_terms_days ?? 30} required /></div>
        <div><FieldLabel required htmlFor="finance-fiscal-month">Fiscal year start month</FieldLabel><Input id="finance-fiscal-month" name="fiscalMonth" type="number" min="1" max="12" defaultValue={settings?.fiscal_year_start_month ?? 7} required /></div>
        <div><FieldLabel required htmlFor="finance-fiscal-day">Fiscal year start day</FieldLabel><Input id="finance-fiscal-day" name="fiscalDay" type="number" min="1" max="31" defaultValue={settings?.fiscal_year_start_day ?? 8} required /></div>
        <div><FieldLabel htmlFor="finance-expense-threshold">Expense approval threshold (ETB)</FieldLabel><Input id="finance-expense-threshold" name="expenseThreshold" type="number" min="0" max="999999999999.99" step="0.01" defaultValue={settings?.expense_approval_threshold ?? 0} /><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Zero means no amount-based threshold is configured.</p></div>
        <div><FieldLabel htmlFor="finance-invoice-threshold">Invoice approval threshold (ETB)</FieldLabel><Input id="finance-invoice-threshold" name="invoiceThreshold" type="number" min="0" max="999999999999.99" step="0.01" defaultValue={settings?.invoice_approval_threshold ?? 0} /><p className="mt-1 text-xs leading-5 text-[var(--betanor-muted)]">Zero means no amount-based threshold is configured.</p></div>
        <div className="flex flex-wrap gap-3 sm:col-span-2"><Button type="submit">Save finance policy</Button><Link href="/workspace/finance" className="rounded-lg border border-[var(--betanor-border)] px-4 py-2 text-sm font-semibold text-[var(--betanor-navy)]">Cancel</Link></div>
      </form>
    </Card>}
  </main>;
}
