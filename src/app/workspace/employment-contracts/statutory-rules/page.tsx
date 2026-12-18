import { redirect } from "next/navigation";

import { EmploymentStatutoryRuleManager } from "@/components/employment/employment-statutory-rule-manager";
import { employmentContext } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

export default async function EmploymentStatutoryRulesPage() {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.statutory.manage")) redirect("/workspace/employment-contracts");
  const { data } = await supabase.from("employment_statutory_rules").select("id,rule_code,effective_from,effective_to,values,source_reference,created_at").eq("workspace_id", access.workspaceId).order("effective_from", { ascending: false }).limit(100);
  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-7 sm:px-6 sm:py-9 lg:px-8"><header><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--betanor-blue)]">People · payroll configuration</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Statutory payroll rules</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Review the effective-dated tax and pension rules used by payroll. Updates apply to future payroll periods; historical rules remain preserved.</p></header><EmploymentStatutoryRuleManager initialRules={(data ?? []) as never[]} /></main>;
}
