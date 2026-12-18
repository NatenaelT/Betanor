import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PayrollSpreadsheet } from "@/components/payroll/payroll-spreadsheet";
import { FieldLabel, Input } from "@/components/ui/input";
import { formatEtb, financeTone, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";
import { compensationForCycle, effectiveRule, progressiveIncomeTax, proratedMonthlySalary, type PayrollTaxRule } from "@/lib/employment/payroll";

export const dynamic = "force-dynamic";
type EmploymentPayrollContract = { employee_id: string; contract_id: string; workflow_status: string; starts_on: string; ends_on: string | null; salary_amount: number | string | null; currency_code: string | null; employment_type: string; duration_type: string; compensation_model: string; pension_eligible: boolean; };

function value(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }

async function generatePayroll(data: FormData) {
  "use server";
  const periodStart = value(data, "periodStart");
  const periodEnd = value(data, "periodEnd");
  if (!periodStart || !periodEnd || periodEnd < periodStart) return;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("payroll.manage")) return;
  const { data: existingCycle } = await supabase.from("payroll_cycles").select("id,status,published_at").eq("workspace_id", access.workspaceId).eq("period_start", periodStart).eq("period_end", periodEnd).maybeSingle();
  if (existingCycle && (existingCycle.published_at || existingCycle.status !== "draft")) return;
  const { data: cycle, error } = existingCycle ? { data: existingCycle, error: null } : await supabase.from("payroll_cycles").insert({ workspace_id: access.workspaceId, period_start: periodStart, period_end: periodEnd, status: "draft" }).select("id,status,published_at").single();
  if (error || !cycle) return;
  const { data: employees } = await supabase.from("employees").select("id,hire_date,employment_status").eq("workspace_id", access.workspaceId).eq("employment_status", "active");
  const employeeIds = (employees ?? []).map((employee) => employee.id);
  const [{ data: contractRows }, { data: compensationItems }, { data: commissionEntries }, { data: statutoryRows }] = await Promise.all([
    employeeIds.length ? supabase.rpc("get_employment_compensation", { p_employee_ids: employeeIds }) : Promise.resolve({ data: [] as never[] }),
    employeeIds.length ? supabase.from("employment_compensation_items").select("id,employee_id,contract_id,component_code,label,amount,currency_code,frequency,effective_from,effective_to,taxable,pensionable,status").in("employee_id", employeeIds).eq("status", "approved").lte("effective_from", periodEnd) : Promise.resolve({ data: [] as never[] }),
    employeeIds.length ? supabase.from("employment_commission_entries").select("id,employee_id,contract_id,amount,earned_on,status,payslip_id").in("employee_id", employeeIds).eq("status", "approved").is("payslip_id", null).gte("earned_on", periodStart).lte("earned_on", periodEnd) : Promise.resolve({ data: [] as never[] }),
    supabase.from("employment_statutory_rules").select("rule_code,effective_from,effective_to,values").eq("workspace_id", access.workspaceId).in("rule_code", ["monthly_employment_income_tax", "private_employee_pension"]).lte("effective_from", periodEnd),
  ]);
  const payrollContracts = (contractRows ?? []) as EmploymentPayrollContract[];
  const rules = (statutoryRows ?? []) as PayrollTaxRule[];
  const slipsToInsert: Array<Record<string, unknown>> = [];
  for (const employee of employees ?? []) {
    const contracts = payrollContracts.filter((item) => item.employee_id === employee.id);
    const contract = [...contracts].filter((item) => item.workflow_status === "active" && String(item.starts_on) <= periodEnd && (!item.ends_on || String(item.ends_on) >= periodStart)).sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)))[0];
    if (!contract) continue;
    const model = String(contract.compensation_model || "fixed_monthly");
    if (!["fixed_monthly", "base_plus_commission", "commission_only", "mixed", "performance_bonus", "retainer"].includes(model)) continue;
    const base = proratedMonthlySalary(Number(contract.salary_amount ?? 0), periodStart, periodEnd, String(contract.starts_on), contract.ends_on ? String(contract.ends_on) : null);
    const items = (compensationItems ?? []).filter((item) => item.employee_id === employee.id && (!item.contract_id || item.contract_id === contract.contract_id) && (!item.effective_to || String(item.effective_to) >= periodStart));
    let taxableAllowances = 0;
    let nontaxableAllowances = 0;
    let pensionableSalary = base;
    for (const item of items) {
      const amount = compensationForCycle(item, periodStart, periodEnd);
      if (item.taxable) taxableAllowances += amount;
      else nontaxableAllowances += amount;
      if (item.pensionable) pensionableSalary += amount;
    }
    const employeeCommissions = (commissionEntries ?? []).filter((entry) => entry.employee_id === employee.id && (!entry.contract_id || entry.contract_id === contract.contract_id));
    const commission = employeeCommissions.reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
    const gross = Math.round((base + taxableAllowances + nontaxableAllowances + commission + Number.EPSILON) * 100) / 100;
    if (gross <= 0) continue;
    const taxRule = effectiveRule(rules, "monthly_employment_income_tax", periodEnd);
    const pensionRule = effectiveRule(rules, "private_employee_pension", periodEnd);
    const incomeTax = progressiveIncomeTax(base + taxableAllowances + commission, taxRule.bands);
    const daysEmployed = employee.hire_date ? Math.floor((new Date(`${periodEnd}T00:00:00Z`).getTime() - new Date(`${employee.hire_date}T00:00:00Z`).getTime()) / 86_400_000) : 0;
    const pensionEligible = Boolean(contract.pension_eligible) && daysEmployed >= Number(pensionRule.applicable_after_days ?? 45);
    const employeePension = pensionEligible ? Math.round((pensionableSalary * Number(pensionRule.employee_rate ?? 0) + Number.EPSILON) * 100) / 100 : 0;
    slipsToInsert.push({ payroll_cycle_id: cycle.id, employee_id: employee.id, gross_pay: gross, deductions: incomeTax + employeePension, net_pay: Math.max(0, gross - incomeTax - employeePension), taxable_allowances: Math.round(taxableAllowances * 100) / 100, nontaxable_allowances: Math.round(nontaxableAllowances * 100) / 100, pensionable_salary: Math.round(pensionableSalary * 100) / 100, pension_eligible: Boolean(contract.pension_eligible), commission_total: Math.round(commission * 100) / 100, currency_code: contract.currency_code || "ETB", status: "draft" });
  }
  if (slipsToInsert.length) {
    await supabase.from("payslips").upsert(slipsToInsert, { onConflict: "payroll_cycle_id,employee_id", ignoreDuplicates: true });
    const { data: cycleSlips } = await supabase.from("payslips").select("id,employee_id").eq("payroll_cycle_id", cycle.id);
    for (const slip of cycleSlips ?? []) {
      for (const commission of (commissionEntries ?? []).filter((entry) => entry.employee_id === slip.employee_id && !entry.payslip_id)) {
        await supabase.from("employment_commission_entries").update({ payslip_id: slip.id }).eq("id", commission.id).eq("status", "approved").is("payslip_id", null);
      }
    }
  }
  revalidatePath("/workspace/payslips");
}

async function updatePayrollCycle(data: FormData) {
  "use server";
  const cycleId = value(data, "cycleId"); const periodStart = value(data, "periodStart"); const periodEnd = value(data, "periodEnd");
  if (!cycleId || !periodStart || !periodEnd || periodEnd < periodStart) return;
  const supabase = await createClient(); const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("payroll.manage")) return;
  await supabase.from("payroll_cycles").update({ period_start: periodStart, period_end: periodEnd }).eq("id", cycleId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  revalidatePath("/workspace/payslips");
}

async function deletePayrollCycle(data: FormData) {
  "use server";
  const cycleId = value(data, "cycleId"); if (!cycleId) return;
  const supabase = await createClient(); const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("payroll.manage")) return;
  await supabase.from("payroll_cycles").delete().eq("id", cycleId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  revalidatePath("/workspace/payslips");
}

async function setPayrollStatus(cycleId: string, status: "submitted" | "approved") {
  "use server";
  const supabase = await createClient(); const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("payroll.manage")) return;
  await supabase.rpc("transition_payroll_cycle", { p_cycle_id: cycleId, p_to_status: status });
  revalidatePath("/workspace/payslips");
}

async function publishPayroll(data: FormData) {
  "use server";
  const cycleId = value(data, "cycleId"); if (!cycleId) return;
  const supabase = await createClient(); const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("payroll.manage")) return;
  await supabase.rpc("publish_payroll_cycle", { p_cycle_id: cycleId, p_notes: value(data, "notes") || null });
  revalidatePath("/workspace/payslips");
}

export default async function PayslipsPage() {
  const supabase = await createClient(); const access = await resolveWorkspace(supabase);
  if (!access.permissions.has("payroll.read_self") && !access.permissions.has("payroll.manage")) redirect("/workspace");
  const canManage = access.permissions.has("payroll.manage");
  const [cyclesResult, slipsResult, employeeResult] = await Promise.all([
    canManage && access.workspaceId ? supabase.from("payroll_cycles").select("id,period_start,period_end,status,processed_at,published_at,email_dispatched_at,payslips(id,employee_id,gross_pay,deductions,net_pay,taxable_allowances,nontaxable_allowances,commission_total,income_tax,employee_pension,employer_pension,other_deductions,currency_code,status,employees(first_name,last_name,employee_number))").eq("workspace_id", access.workspaceId).order("period_start", { ascending: false }).limit(12) : Promise.resolve({ data: [] as never[] }),
    supabase.from("payslips").select("id,gross_pay,deductions,net_pay,taxable_allowances,nontaxable_allowances,commission_total,income_tax,employee_pension,employer_pension,other_deductions,currency_code,status,published_at,payroll_cycles(period_start,period_end)").order("created_at", { ascending: false }).limit(30),
    access.userId ? supabase.from("employees").select("id,employee_number,first_name,last_name").eq("profile_id", access.userId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const today = new Date(); const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10); const lastOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).toISOString().slice(0, 10);
  const ownSlips = slipsResult.data ?? [];
  return <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">People & finance</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Payroll & payslips</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Draft, update, approve, and publish controlled payroll cycles. Publishing creates employee notifications and locks the published pay run.</p></div><Badge tone={canManage ? "info" : "success"}>{canManage ? "Payroll manager" : "Self service"}</Badge></div>
    {canManage ? <Card className="mt-8 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">Create payroll draft</h2><p className="mt-2 text-sm leading-6 text-[var(--betanor-muted)]">The baseline uses each active employee&apos;s current contract. Configure Ethiopian tax, pension, benefits, and attendance rules in system configuration before relying on statutory filings.</p><form action={generatePayroll} className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end"><div><FieldLabel required htmlFor="payroll-start">Period start</FieldLabel><Input id="payroll-start" name="periodStart" type="date" defaultValue={firstOfMonth} required /></div><div><FieldLabel required htmlFor="payroll-end">Period end</FieldLabel><Input id="payroll-end" name="periodEnd" type="date" defaultValue={lastOfMonth} required /></div><Button type="submit">Create draft</Button></form></Card> : null}
    {canManage ? <Card className="mt-8 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">Payroll cycles</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Edit draft values in the portal or Excel, then submit, approve, and publish the controlled run.</p></div><div className="divide-y divide-[var(--betanor-border)]">{(cyclesResult.data ?? []).length ? (cyclesResult.data ?? []).map((cycle) => { const slips = cycle.payslips ?? []; const total = slips.reduce((sum, slip) => sum + Number(slip.net_pay ?? 0), 0); const editable = cycle.status === "draft" && !cycle.published_at; return <div key={cycle.id} className="px-4 py-5 sm:px-5"><div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{cycle.period_start} → {cycle.period_end}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{slips.length} slips · net {formatEtb(total)}{cycle.published_at ? ` · published ${new Date(cycle.published_at).toLocaleDateString("en-ET")}` : ""}</p></div><div className="flex flex-wrap items-center gap-2"><Badge tone={cycle.published_at ? "success" : financeTone(cycle.status)}>{cycle.published_at ? "Published" : titleCase(cycle.status)}</Badge>{editable ? <><form action={updatePayrollCycle} className="flex flex-wrap items-center gap-1"><input type="hidden" name="cycleId" value={cycle.id}/><Input aria-label="Period start" className="h-9 min-h-9 w-36 text-xs" name="periodStart" type="date" defaultValue={cycle.period_start}/><Input aria-label="Period end" className="h-9 min-h-9 w-36 text-xs" name="periodEnd" type="date" defaultValue={cycle.period_end}/><Button size="sm" type="submit" variant="outline">Update</Button></form><form action={deletePayrollCycle}><input type="hidden" name="cycleId" value={cycle.id}/><Button size="sm" type="submit" variant="ghost">Delete</Button></form><form action={setPayrollStatus.bind(null, cycle.id, "submitted")}><Button size="sm" type="submit">Submit</Button></form></> : null}{cycle.status === "submitted" && !cycle.published_at ? <form action={setPayrollStatus.bind(null, cycle.id, "approved")}><Button size="sm" type="submit">Approve</Button></form> : null}{cycle.status === "approved" && !cycle.published_at ? <form action={publishPayroll}><input type="hidden" name="cycleId" value={cycle.id}/><Button size="sm" type="submit">Publish & notify</Button></form> : null}</div></div>{slips.length ? <PayrollSpreadsheet cycleId={cycle.id} editable={editable} slips={slips as never[]} /> : <p className="mt-3 text-xs text-[var(--betanor-muted)]">No active employees with a salary contract were found.</p>}</div>; }) : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No payroll cycles yet.</p>}</div></Card> : null}
    <Card className="mt-8 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">{canManage ? "Employee payslip access" : "My payslips"}</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{employeeResult.data ? `Employee ${employeeResult.data.employee_number}` : "Your published salary records"}</p></div>{ownSlips.length ? <div className="divide-y divide-[var(--betanor-border)]">{ownSlips.map((slip) => { const cycle = Array.isArray(slip.payroll_cycles) ? slip.payroll_cycles[0] : slip.payroll_cycles; return <div key={slip.id} className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{cycle?.period_start || "Period"} → {cycle?.period_end || ""}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Gross {formatEtb(Number(slip.gross_pay ?? 0))} · Deductions {formatEtb(Number(slip.deductions ?? 0))}</p></div><div className="flex items-center gap-4"><span className="text-sm font-semibold text-[var(--betanor-navy)]">{formatEtb(Number(slip.net_pay ?? 0))}</span><Badge tone={slip.published_at ? "success" : financeTone(slip.status)}>{slip.published_at ? "Published" : titleCase(slip.status)}</Badge></div></div>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No payslips are available yet. Published cycles will appear here.</p>}</Card>
  </main>;
}
