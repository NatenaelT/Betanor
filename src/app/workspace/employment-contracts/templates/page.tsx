import { redirect } from "next/navigation";

import { EmploymentTemplateManager } from "@/components/employment/employment-template-manager";
import { EmploymentClauseTemplateManager } from "@/components/employment/employment-clause-template-manager";
import { Card } from "@/components/ui/card";
import { employmentContext } from "@/lib/employment/server";
import type { EmploymentClauseTemplate } from "@/lib/employment/clause-templates";

export const dynamic = "force-dynamic";

export default async function EmploymentTemplatesPage() {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) redirect("/workspace/employment-contracts");
  const [{ data: templates }, { data: departments }, { data: positions }, { data: clauses }] = await Promise.all([
    supabase.from("employment_contract_templates").select("id,name,employment_type,department_id,position_id,clauses,fields,is_active,created_at,updated_at").eq("workspace_id", access.workspaceId).order("updated_at", { ascending: false }).limit(100),
    supabase.from("departments").select("id,name").eq("workspace_id", access.workspaceId).eq("status", "active").order("name").limit(200),
    supabase.from("positions").select("id,title").eq("workspace_id", access.workspaceId).eq("status", "active").order("title").limit(500),
    supabase.from("employment_clause_templates").select("id,field_key,name,content,is_active,created_at,updated_at").eq("workspace_id", access.workspaceId).order("field_key").order("name").limit(500),
  ]);
  const rows = (templates ?? []) as never[];
  const departmentOptions = (departments ?? []).map((row) => ({ id: row.id, label: row.name }));
  const positionOptions = (positions ?? []).map((row) => ({ id: row.id, label: row.title }));
  return <main className="mx-auto max-w-6xl space-y-8 px-4 py-7 sm:px-6 sm:py-9 lg:px-8"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--betanor-blue)]">People · agreements</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Agreement templates</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Maintain reusable clause text and full agreement defaults. Saved wording is copied into new drafts; later template edits never change existing agreements.</p></div>{!templates?.length?<Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Standard agreement templates have not been loaded. You can create one below.</Card>:null}<section><h2 className="mb-3 text-xl font-semibold text-[var(--betanor-navy)]">Full agreement templates</h2><EmploymentTemplateManager templates={rows} departments={departmentOptions} positions={positionOptions}/></section><EmploymentClauseTemplateManager templates={(clauses ?? []) as EmploymentClauseTemplate[]}/></main>;
}
