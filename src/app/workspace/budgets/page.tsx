import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmActionButton } from "@/components/ui/confirm-action-button";
import { PageControls } from "@/components/ui/page-controls";
import { FieldLabel, Input } from "@/components/ui/input";
import { financeTone, formatEtb, titleCase } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;
const BUDGET_SELECT = "id,fiscal_year,planned_amount,currency_code,status,department_id,project_id,category_id,departments(name),projects(name),finance_categories(name)";

function relationName(value: unknown) {
  if (Array.isArray(value)) return String((value[0] as { name?: string } | undefined)?.name ?? "");
  return value && typeof value === "object" ? String((value as { name?: string }).name ?? "") : "";
}

function validAmount(value: string) {
  return /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value) && Number(value) > 0;
}

async function validBudgetReferences(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string, departmentId: string, projectId: string, categoryId: string) {
  const [department, project, category] = await Promise.all([
    departmentId ? supabase.from("departments").select("id").eq("id", departmentId).eq("workspace_id", workspaceId).maybeSingle() : Promise.resolve({ data: { id: "" } }),
    projectId ? supabase.from("projects").select("id").eq("id", projectId).eq("workspace_id", workspaceId).maybeSingle() : Promise.resolve({ data: { id: "" } }),
    categoryId ? supabase.from("finance_categories").select("id").eq("id", categoryId).eq("workspace_id", workspaceId).eq("category_type", "expense").maybeSingle() : Promise.resolve({ data: { id: "" } }),
  ]);
  return Boolean(department.data && project.data && category.data);
}

async function saveBudget(budgetId: string | null, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const fiscalYear = Number(data.get("fiscalYear") ?? 0);
  const amount = String(data.get("plannedAmount") ?? "").trim();
  const departmentId = String(data.get("departmentId") ?? "") || null;
  const projectId = String(data.get("projectId") ?? "") || null;
  const categoryId = String(data.get("categoryId") ?? "") || null;
  if (!Number.isInteger(fiscalYear) || fiscalYear < 1900 || fiscalYear > 9998 || !validAmount(amount)) redirect("/workspace/budgets?budget_error=invalid");
  if (!(await validBudgetReferences(supabase, access.workspaceId, departmentId ?? "", projectId ?? "", categoryId ?? ""))) redirect("/workspace/budgets?budget_error=reference");

  const values = { fiscal_year: fiscalYear, planned_amount: amount, currency_code: "ETB", department_id: departmentId, project_id: projectId, category_id: categoryId, updated_at: new Date().toISOString() };
  const result = budgetId
    ? await supabase.from("budgets").update(values).eq("id", budgetId).eq("workspace_id", access.workspaceId).eq("status", "draft")
    : await supabase.from("budgets").insert({ ...values, workspace_id: access.workspaceId, status: "draft" });
  if (result.error) redirect("/workspace/budgets?budget_error=save");
  revalidatePath("/workspace/budgets"); revalidatePath("/workspace/finance");
  redirect("/workspace/budgets?budget_notice=saved");
}

async function approveBudget(budgetId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.approve")) return;
  const { error } = await supabase.rpc("finance_approve_budget", { p_budget_id: budgetId, p_workspace_id: access.workspaceId });
  if (!error) { revalidatePath("/workspace/budgets"); revalidatePath("/workspace/finance"); redirect("/workspace/budgets?budget_notice=approved"); }
}

async function deleteBudget(budgetId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const { error } = await supabase.from("budgets").delete().eq("id", budgetId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  if (!error) { revalidatePath("/workspace/budgets"); revalidatePath("/workspace/finance"); redirect("/workspace/budgets?budget_notice=deleted"); }
}

function ethiopianToday() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; year?: string; status?: string; edit?: string; budget_notice?: string; budget_error?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const { workspaceId, permissions } = access;
  const canCreate = permissions.has("finance.create");
  const canApprove = permissions.has("finance.approve");
  const canRead = permissions.has("finance.read");
  const budgetNotice = ({ saved: "Budget draft saved.", approved: "Budget baseline approved.", deleted: "Budget draft deleted." } as Record<string, string>)[String(params.budget_notice ?? "")];
  const budgetError = ({ invalid: "Enter a fiscal year and ETB amount with up to two decimal places.", reference: "Choose a department, project, or category from this workspace.", save: "The budget draft was not saved. Review the fields and try again." } as Record<string, string>)[String(params.budget_error ?? "")];
  const page = Math.max(1, Math.min(5000, Number(params.page) || 1));
  const search = String(params.q ?? "").replace(/[^\p{L}\p{N} \-]/gu, "").trim().slice(0, 80);
  const yearFilter = /^\d{4}$/.test(String(params.year ?? "")) ? Number(params.year) : null;
  const statusFilter = ["draft", "approved", "rejected", "cancelled"].includes(String(params.status)) ? String(params.status) : "";

  const settingsResult = workspaceId
    ? await supabase.from("workspace_finance_settings").select("fiscal_year_start_month,fiscal_year_start_day").eq("workspace_id", workspaceId).maybeSingle()
    : { data: null };
  const today = ethiopianToday();
  const startMonth = Math.max(1, Math.min(12, Number(settingsResult.data?.fiscal_year_start_month ?? 7)));
  const startDay = Math.max(1, Math.min(31, Number(settingsResult.data?.fiscal_year_start_day ?? 8)));
  const fiscalYear = today.month < startMonth || (today.month === startMonth && today.day < startDay) ? today.year - 1 : today.year;

  const [departmentsResult, projectsResult, categoriesResult, budgetsResult, summaryResult] = workspaceId
    ? await Promise.all([
      supabase.from("departments").select("id,name,code").eq("workspace_id", workspaceId).order("name").limit(500),
      supabase.from("projects").select("id,name,project_code").eq("workspace_id", workspaceId).order("name").limit(500),
      supabase.from("finance_categories").select("id,name,category_type").eq("workspace_id", workspaceId).eq("category_type", "expense").order("name").limit(500),
      (async () => {
        let query = supabase.from("budgets").select(BUDGET_SELECT, { count: "exact" }).eq("workspace_id", workspaceId);
        if (yearFilter) query = query.eq("fiscal_year", yearFilter);
        if (statusFilter) query = query.eq("status", statusFilter);
        if (search) query = query.eq("fiscal_year", /^\d{4}$/.test(search) ? Number(search) : -1);
        return query.order("fiscal_year", { ascending: false }).order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      })(),
      canRead ? supabase.rpc("finance_budget_period_summary", { p_workspace_id: workspaceId, p_fiscal_year: fiscalYear }) : Promise.resolve({ data: null }),
    ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [], count: 0 }, { data: null }];

  const budgets = budgetsResult.data ?? [];
  const hasNextPage = budgets.length > PAGE_SIZE;
  const shownBudgets = budgets.slice(0, PAGE_SIZE);
  const pageEdit = shownBudgets.find((budget) => budget.id === params.edit && budget.status === "draft");
  const editBudget = params.edit && workspaceId
    ? pageEdit ?? (await supabase.from("budgets").select(BUDGET_SELECT).eq("id", params.edit).eq("workspace_id", workspaceId).eq("status", "draft").maybeSingle()).data
    : null;
  const summary = summaryResult.data as { approved_plan?: number; draft_plan?: number; approved_spend?: number } | null;
  const approvedPlan = Number(summary?.approved_plan ?? 0);
  const draftPlan = Number(summary?.draft_plan ?? 0);
  const approvedSpend = Number(summary?.approved_spend ?? 0);
  const action = canCreate ? saveBudget.bind(null, editBudget?.id ?? null) : undefined;
  const canView = canRead || canCreate || canApprove;

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · budgets</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Budget control</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Plan ETB by year, department, project, and cost category. Drafts stay editable; approved baselines are locked. The Ethiopian federal fiscal year default is July 8 to July 7; the FY label is the Gregorian year it starts.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)] hover:underline">← Finance overview</Link></div>
    {budgetNotice ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{budgetNotice}</p> : null}{budgetError ? <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{budgetError}</p> : null}
    {!workspaceId || !canView ? <Card className="mt-8 p-6">Finance access is required.</Card> : <>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">FY {fiscalYear} approved plan</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(approvedPlan)}</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Draft plan</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(draftPlan)}</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">FY approved spend</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(approvedSpend)}</p></Card><Card className="p-5"><p className="text-xs font-semibold tracking-wide text-[var(--betanor-muted)] uppercase">Variance · management view</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{formatEtb(approvedPlan - approvedSpend)}</p></Card></div>
      {canCreate && action ? <Card className="mt-8 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">{editBudget ? "Update budget draft" : "Record a budget line"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Choose the owner and allocation that finance approved for this planning line.</p><form action={action} className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4"><div><FieldLabel htmlFor="budget-year">Fiscal year</FieldLabel><Input id="budget-year" defaultValue={editBudget?.fiscal_year ?? fiscalYear} min="1900" max="9998" name="fiscalYear" required type="number"/></div><div><FieldLabel htmlFor="budget-amount">Planned amount (ETB)</FieldLabel><Input id="budget-amount" defaultValue={editBudget ? Number(editBudget.planned_amount).toFixed(2) : ""} min="0.01" name="plannedAmount" required step="0.01" type="number"/></div><div><FieldLabel htmlFor="budget-department">Department owner</FieldLabel><select id="budget-department" name="departmentId" defaultValue={editBudget?.department_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department owner</option>{departmentsResult.data?.map((department) => <option key={department.id} value={department.id}>{department.name} · {department.code}</option>)}</select></div><div><FieldLabel htmlFor="budget-category">Cost category</FieldLabel><select id="budget-category" name="categoryId" defaultValue={editBudget?.category_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No category assigned</option>{categoriesResult.data?.map((category) => <option key={category.id} value={category.id}>{category.name} · {titleCase(category.category_type)}</option>)}</select></div><div className="md:col-span-2 xl:col-span-4"><FieldLabel htmlFor="budget-project">Project allocation</FieldLabel><select id="budget-project" name="projectId" defaultValue={editBudget?.project_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No project allocation</option>{projectsResult.data?.map((project) => <option key={project.id} value={project.id}>{project.name} · {project.project_code}</option>)}</select></div><div className="flex gap-2 md:col-span-2 xl:col-span-4"><Button type="submit">{editBudget ? "Save draft changes" : "Save budget draft"}</Button>{editBudget ? <Link href="/workspace/budgets" className="rounded-lg border border-[var(--betanor-border)] px-4 py-2 text-sm font-semibold">Cancel</Link> : null}</div></form></Card> : null}
      <Card className="mt-8 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Budget register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{budgetsResult.count ?? shownBudgets.length} records match your filters.</p></div><Badge tone="info">ETB</Badge></div><form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5"><Input aria-label="Search fiscal year" name="q" defaultValue={search} placeholder="Search by fiscal year"/><Input aria-label="Filter fiscal year" name="year" type="number" min="1900" max="9998" defaultValue={yearFilter ?? ""} placeholder="Any fiscal year"/><select aria-label="Filter budget status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">All statuses</option>{["draft","approved","rejected","cancelled"].map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}</select><Button type="submit" variant="outline">Apply filters</Button><Link href="/workspace/budgets" className="rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-center text-sm font-semibold">Clear</Link></form></div>
        {shownBudgets.length ? <div className="divide-y divide-[var(--betanor-border)]">{shownBudgets.map((budget) => <div key={budget.id} className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[var(--betanor-navy)]">FY {budget.fiscal_year} · {relationName(budget.departments) || "Workspace"}</p><Badge tone={financeTone(budget.status)}>{titleCase(budget.status)}</Badge></div><p className="mt-1 text-xs text-[var(--betanor-muted)]">{relationName(budget.projects) || "No project allocation"} · {relationName(budget.finance_categories) || "No category"}</p></div><div className="flex flex-wrap items-center gap-3"><p className="text-sm font-semibold text-[var(--betanor-navy)]">{formatEtb(budget.planned_amount)}</p>{canCreate && budget.status === "draft" ? <><Link href={`/workspace/budgets?edit=${budget.id}`} className="rounded-md border px-3 py-2 text-xs font-semibold text-[var(--betanor-blue)]">Update</Link><ConfirmActionButton action={deleteBudget.bind(null, budget.id)} confirmation="Delete this unapproved budget draft? This cannot be undone." className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</ConfirmActionButton></> : null}{canApprove && budget.status === "draft" ? <form action={approveBudget.bind(null, budget.id)}><Button size="sm" type="submit">Approve baseline</Button></form> : null}</div></div>)}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No budget lines match your filters.</p>}
        <PageControls page={page} hasPrevious={page > 1} hasNext={hasNextPage} hrefForPage={(next) => { const query = new URLSearchParams(); if (search) query.set("q", search); if (yearFilter) query.set("year", String(yearFilter)); if (statusFilter) query.set("status", statusFilter); query.set("page", String(next)); return `/workspace/budgets?${query.toString()}`; }} label="Budget page"/>
      </Card>
    </>}
  </main>;
}
