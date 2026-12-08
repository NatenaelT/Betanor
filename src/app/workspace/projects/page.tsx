import Link from "next/link";

import { createProject } from "@/app/workspace/projects/actions";
import { ProjectPortfolio, type ProjectPortfolioItem } from "@/components/projects/project-portfolio";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
import { PageControls } from "@/components/ui/page-controls";
import { createClient } from "@/lib/supabase/server";
import { relationArray } from "@/lib/supabase/relations";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const notices: Record<string, string> = {
  access: "Your account does not have project management access.",
  validation: "Check the project name, date range, and budget, then try again.",
  create: "The project could not be created. Check customer and contract links and try again.",
  archive: "The project could not be archived. Refresh the page and try again.",
  restore: "The project could not be restored. Refresh the page and try again.",
};

const PAGE_SIZE = 24;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; archived?: string; page?: string; search?: string; status?: string }> }) {
  const [{ error: errorCode, notice, archived: archivedFilter, page: rawPage, search: rawSearch, status: rawStatus }, supabase] = await Promise.all([searchParams, createClient()]);
  const page = Math.max(1, Math.min(5000, Number(rawPage) || 1));
  const showArchived = archivedFilter === "1";
  const searchTerm = (rawSearch ?? "").trim().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").slice(0, 80);
  const statusFilter = ["not_started", "in_progress", "blocked", "completed", "cancelled"].includes(rawStatus ?? "") ? rawStatus : "";
  const access = await resolveWorkspace(supabase);
  const canManageProjects = access.hasStaffRole && access.permissions.has("project.manage");
  let projectsQuery = access.workspaceId
    ? supabase.from("projects").select("id,project_code,name,status,starts_on,ends_on,budget_amount,currency_code,archived_at,customers(name),milestones(count),tasks(count)", { count: "exact" })
      .eq("workspace_id", access.workspaceId).order("created_at", { ascending: false })
    : null;
  if (projectsQuery) {
    projectsQuery = showArchived ? projectsQuery.not("archived_at", "is", null) : projectsQuery.is("archived_at", null);
    if (searchTerm) projectsQuery = projectsQuery.or(`name.ilike.%${searchTerm}%,project_code.ilike.%${searchTerm}%`);
    if (statusFilter) projectsQuery = projectsQuery.eq("status", statusFilter);
  }
  const [customers, contracts, employees, departments, projects] = await Promise.all([
    canManageProjects ? supabase.from("customers").select("id,name").order("name").limit(200) : Promise.resolve({ data: [] }),
    canManageProjects ? supabase.from("contracts").select("id,title").order("created_at", { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
    canManageProjects ? supabase.from("employees").select("id,first_name,last_name,employee_number").eq("employment_status", "active").order("first_name").limit(200) : Promise.resolve({ data: [] }),
    canManageProjects ? supabase.from("departments").select("id,name").eq("status", "active").order("name").limit(200) : Promise.resolve({ data: [] }),
    projectsQuery ? projectsQuery.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1) : Promise.resolve({ data: [], error: null, count: 0 }),
  ]);
  const totalCount = projects.count ?? 0;
  const hasNextPage = totalCount > page * PAGE_SIZE;
  const projectRows = (projects.data ?? []).slice(0, PAGE_SIZE).map((project): ProjectPortfolioItem => ({
    id: project.id,
    project_code: project.project_code,
    name: project.name,
    status: project.status,
    archived: Boolean(project.archived_at),
    customer: relationArray(project.customers)[0]?.name || "Internal project",
    budget_amount: project.budget_amount === null ? null : Number(project.budget_amount),
    currency_code: project.currency_code || "ETB",
    starts_on: project.starts_on,
    ends_on: project.ends_on,
    milestone_count: Number((project.milestones?.[0] as { count?: number } | undefined)?.count ?? project.milestones?.length ?? 0),
    task_count: Number((project.tasks?.[0] as { count?: number } | undefined)?.count ?? project.tasks?.length ?? 0),
  }));

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Work · Portfolio</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Projects</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Plan delivery across customers, teams, milestones, tasks, dates, and budgets from one working portfolio.</p></div><Link href="/workspace/tasks" className="text-sm font-semibold text-[var(--betanor-blue)] hover:underline">Open task workspace →</Link></div>

    {notice === "archived" ? <Card className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Project archived. Its records and links are retained and can be restored.</Card> : null}
    {notice === "restored" ? <Card className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Project restored to the active portfolio.</Card> : null}
    {errorCode && notices[errorCode] ? <Card className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">{notices[errorCode]}</Card> : null}

    {canManageProjects && !showArchived ? <Card className="mt-7 overflow-hidden">
      <details>
        <summary className="group flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span><span className="block font-semibold text-[var(--betanor-navy)]">Create a project</span><span className="mt-1 block text-sm text-[var(--betanor-muted)]">Project code is automatic; the customer, dates, budget, and manager are optional.</span></span>
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--betanor-border)] text-lg text-[var(--betanor-navy)] transition group-open:rotate-45">+</span>
        </summary>
        <form action={createProject} className="grid gap-4 border-t border-[var(--betanor-border)] bg-slate-50/70 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3">
          <div className="sm:col-span-2"><FieldLabel required htmlFor="project-name">Project name</FieldLabel><Input id="project-name" name="name" required maxLength={180} placeholder="Project or delivery engagement" /></div>
          <div><FieldLabel htmlFor="project-customer">Customer</FieldLabel><select id="project-customer" name="customerId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Internal project</option>{customers.data?.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></div>
          <div><FieldLabel htmlFor="project-contract">Contract</FieldLabel><select id="project-contract" name="contractId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No linked contract</option>{contracts.data?.map((contract) => <option key={contract.id} value={contract.id}>{contract.title}</option>)}</select></div>
          <div><FieldLabel htmlFor="project-department">Department</FieldLabel><select id="project-department" name="departmentId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department</option>{departments.data?.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></div>
          <div><FieldLabel htmlFor="project-manager">Project manager</FieldLabel><select id="project-manager" name="projectManagerId" className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Not assigned</option>{employees.data?.map((employee) => <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name} · {employee.employee_number}</option>)}</select></div>
          <div><FieldLabel htmlFor="project-budget">Budget</FieldLabel><Input id="project-budget" name="budget" min="0" step="0.01" type="number" placeholder="Optional amount" /></div>
          <div><FieldLabel htmlFor="project-currency">Currency</FieldLabel><Input id="project-currency" name="currencyCode" maxLength={3} defaultValue="ETB" /></div>
          <div><FieldLabel htmlFor="project-start">Start date</FieldLabel><Input id="project-start" name="startsOn" type="date" /></div>
          <div><FieldLabel htmlFor="project-end">End date</FieldLabel><Input id="project-end" name="endsOn" type="date" /></div>
          <div className="sm:col-span-2 xl:col-span-3"><FieldLabel htmlFor="project-description">Description / scope</FieldLabel><textarea id="project-description" name="description" rows={3} maxLength={5000} className="w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 py-2 text-sm" placeholder="Scope, key outcomes, or delivery context" /></div>
          <div className="sm:col-span-2 xl:col-span-3"><Button type="submit">Create project</Button></div>
        </form>
      </details>
    </Card> : showArchived ? null : <Card className="mt-7 p-5 text-sm text-[var(--betanor-muted)]">Project creation and administration are available to users with the project.manage permission.</Card>}

    <div className="mt-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div><h2 className="text-xl font-semibold text-[var(--betanor-navy)]">{showArchived ? "Archived projects" : "Project portfolio"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">{totalCount} project{totalCount === 1 ? "" : "s"} {showArchived ? "archived" : "in this view"}.</p></div>
      <Link href={showArchived ? "/workspace/projects" : "/workspace/projects?archived=1"} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-semibold text-[var(--betanor-blue)] hover:bg-slate-50">{showArchived ? "View active projects" : "View archived projects"}</Link>
    </div>
    <Card className="mt-4 p-4 sm:p-5"><form method="get" className="grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_12rem_auto]"><input type="hidden" name="archived" value={showArchived ? "1" : "0"}/><Input aria-label="Search projects" name="search" defaultValue={rawSearch ?? ""} placeholder="Search project or code"/><select aria-label="Filter projects by status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">All statuses</option>{["not_started", "in_progress", "blocked", "completed", "cancelled"].map((status) => <option key={status} value={status}>{status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}</option>)}</select><Button type="submit" variant="outline">Apply filters</Button></form></Card>
    {projects.error ? <Card className="mt-6 p-6 text-sm text-[var(--betanor-danger)]">Projects could not be loaded. Check that your staff role includes Work access.</Card> : <><ProjectPortfolio projects={projectRows} totalCount={totalCount} archived={showArchived} /><PageControls page={page} hasPrevious={page > 1} hasNext={hasNextPage} hrefForPage={(next) => { const params = new URLSearchParams(); if (showArchived) params.set("archived", "1"); if (rawSearch) params.set("search", rawSearch); if (statusFilter) params.set("status", statusFilter); params.set("page", String(next)); return `/workspace/projects?${params.toString()}`; }} /></>}
  </main>;
}
