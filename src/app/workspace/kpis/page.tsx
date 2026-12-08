import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

import {
  changeStrategyStatus,
  saveAnnualGoal,
  saveDepartmentGoal,
  saveInitiative,
  saveKpi,
  saveStrategy,
} from "./actions";

export const dynamic = "force-dynamic";

const pageSize = 30;
const allowedStatuses = new Set(["all", "draft", "active", "inactive", "archived"]);

type SearchParams = Promise<{ q?: string; status?: string; page?: string; saved?: string; error?: string }>;
type DirectoryOption = { option_type: string; id: string; label: string; parent_id: string | null };

function statusTone(status: string) {
  if (status === "active") return "success" as const;
  if (status === "inactive") return "warning" as const;
  if (status === "archived") return "neutral" as const;
  return "draft" as const;
}

function displayDate(date: string | null) {
  if (!date) return "Not set";
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB");
}

function numberText(value: number | string | null) {
  if (value === null || value === "") return "Not set";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 }).format(parsed) : "Not set";
}

function StatusAction({ entity, id, status, label }: { entity: string; id: string; status: string; label: string }) {
  return <form action={changeStrategyStatus}>
    <input type="hidden" name="entity" value={entity} />
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="status" value={status} />
    <Button type="submit" size="sm" variant={status === "active" ? "primary" : "outline"}>{label}</Button>
  </form>;
}

function EmployeeSelect({ owners, value }: { owners: DirectoryOption[]; value?: string | null }) {
  return <select name="ownerId" defaultValue={value ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">
    <option value="">No owner assigned</option>
    {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.label}</option>)}
  </select>;
}

function DescriptionField({ value }: { value?: string | null }) {
  return <label className="grid gap-1.5 text-sm font-medium text-[var(--betanor-navy)]">Description
    <textarea name="description" rows={3} maxLength={4000} defaultValue={value ?? ""} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-normal" />
  </label>;
}

function RecordStatusActions({ entity, id, status, canConfigure, canReview }: { entity: string; id: string; status: string; canConfigure: boolean; canReview: boolean }) {
  const canEditStatus = status === "active" ? canReview : canConfigure || canReview;
  if (!canEditStatus) return null;
  return <div className="flex flex-wrap gap-2">
    {status !== "active" && status !== "archived" && canReview ? <StatusAction entity={entity} id={id} status="active" label="Activate" /> : null}
    {status === "active" && canReview ? <StatusAction entity={entity} id={id} status="inactive" label="Set inactive" /> : null}
    {status !== "archived" && (status !== "active" ? canConfigure || canReview : canReview) ? <StatusAction entity={entity} id={id} status="archived" label="Archive" /> : null}
    {status === "archived" && (canConfigure || canReview) ? <StatusAction entity={entity} id={id} status="draft" label="Restore as draft" /> : null}
  </div>;
}

export default async function KpisPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 80);
  const status = allowedStatuses.has(params.status ?? "") ? params.status ?? "all" : "all";
  const pageNumber = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const offset = (pageNumber - 1) * pageSize;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId) redirect("/workspace");
  const canConfigure = access.hasStaffRole && access.permissions.has("kpi.configure");
  const canReview = access.hasStaffRole && access.permissions.has("kpi.review");
  const canReadTeam = access.permissions.has("kpi.read_team") || canConfigure || canReview;
  const canReadSelf = access.permissions.has("kpi.read_self");
  if (!canReadTeam && !canReadSelf) redirect("/workspace");

  const pattern = query ? `%${query.replace(/[\\%_]/g, "\\$&")}%` : null;
  const addStatus = <T extends { eq: (column: "status", value: string) => T }>(builder: T) => status === "all" ? builder : builder.eq("status", status);
  const [strategiesResult, annualGoalsResult, departmentGoalsResult, initiativesResult, kpisResult, optionsResult] = await Promise.all([
    canReadTeam && canReadTeam
      ? (() => { let request = supabase.from("strategies").select("id,title,description,starts_on,ends_on,status,updated_at", { count: "exact" }).eq("workspace_id", access.workspaceId).order("updated_at", { ascending: false }).range(offset, offset + pageSize - 1); if (pattern) request = request.ilike("title", pattern); return addStatus(request); })()
      : Promise.resolve({ data: [], count: 0, error: null }),
    canReadTeam
      ? (() => { let request = supabase.from("annual_goals").select("id,strategy_id,title,description,fiscal_year,owner_id,status,updated_at", { count: "exact" }).order("updated_at", { ascending: false }).range(offset, offset + pageSize - 1); if (pattern) request = request.ilike("title", pattern); return addStatus(request); })()
      : Promise.resolve({ data: [], count: 0, error: null }),
    canReadTeam
      ? (() => { let request = supabase.from("department_goals").select("id,annual_goal_id,department_id,title,description,owner_id,status,updated_at", { count: "exact" }).order("updated_at", { ascending: false }).range(offset, offset + pageSize - 1); if (pattern) request = request.ilike("title", pattern); return addStatus(request); })()
      : Promise.resolve({ data: [], count: 0, error: null }),
    canReadTeam
      ? (() => { let request = supabase.from("initiatives").select("id,workspace_id,department_goal_id,title,description,owner_id,status,starts_on,ends_on,updated_at", { count: "exact" }).eq("workspace_id", access.workspaceId).order("updated_at", { ascending: false }).range(offset, offset + pageSize - 1); if (pattern) request = request.ilike("title", pattern); return addStatus(request); })()
      : Promise.resolve({ data: [], count: 0, error: null }),
    (() => { let request = supabase.from("kpis").select("id,workspace_id,department_id,annual_goal_id,department_goal_id,name,description,unit,target_value,current_value,period_start,period_end,owner_id,status", { count: "exact" }).eq("workspace_id", access.workspaceId).order("period_end", { ascending: true, nullsFirst: false }).range(offset, offset + pageSize - 1); if (pattern) request = request.ilike("name", pattern); return addStatus(request); })(),
    canReadTeam ? supabase.rpc("kpi_directory_options", { p_workspace_id: access.workspaceId }) : Promise.resolve({ data: [], error: null }),
  ]);

  const strategies = strategiesResult.data ?? [];
  const annualGoals = annualGoalsResult.data ?? [];
  const departmentGoals = departmentGoalsResult.data ?? [];
  const initiatives = initiativesResult.data ?? [];
  const kpis = kpisResult.data ?? [];
  const options = (optionsResult.data ?? []) as DirectoryOption[];
  const owners = options.filter((item) => item.option_type === "employee");
  const departments = options.filter((item) => item.option_type === "department");
  const directoryStrategies = options.filter((item) => item.option_type === "strategy");
  const directoryAnnualGoals = options.filter((item) => item.option_type === "annual_goal");
  const directoryDepartmentGoals = options.filter((item) => item.option_type === "department_goal");
  const ownerNames = new Map(owners.map((owner) => [owner.id, owner.label]));
  const departmentNames = new Map(departments.map((department) => [department.id, department.label]));
  const strategyNames = new Map(directoryStrategies.map((strategy) => [strategy.id, strategy.label]));
  const annualGoalNames = new Map(directoryAnnualGoals.map((goal) => [goal.id, goal.label]));
  const departmentGoalNames = new Map(directoryDepartmentGoals.map((goal) => [goal.id, goal.label]));
  const totalCounts = [strategiesResult.count, annualGoalsResult.count, departmentGoalsResult.count, initiativesResult.count, kpisResult.count].map((count) => Number(count ?? 0));
  const hasNext = totalCounts.some((count) => count > offset + pageSize);
  const hasPrevious = pageNumber > 1;
  const hasQueryError = [strategiesResult.error, annualGoalsResult.error, departmentGoalsResult.error, initiativesResult.error, kpisResult.error, optionsResult.error].some(Boolean);
  const pager = (nextPage: number) => {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (status !== "all") next.set("status", status);
    next.set("page", String(nextPage));
    return `/workspace/kpis?${next.toString()}`;
  };

  return <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div>
        <p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Strategy &amp; performance</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Strategy and KPI management</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Manage the chain from strategy to annual goal, department goal, initiative, and measurable result. New records start as drafts; reviewers activate approved records.</p>
      </div>
      <div className="flex flex-wrap gap-2">{canConfigure ? <Badge tone="info">Configure</Badge> : null}{canReview ? <Badge tone="success">Review and activate</Badge> : null}{!canConfigure && !canReview ? <Badge tone="neutral">Read only</Badge> : null}</div>
    </div>

    {params.saved ? <Card role="status" className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Saved successfully. Authorized auditors can review its audit history.</Card> : null}
    {params.error ? <Card role="alert" className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">This change could not be saved. Check required fields, parent records, dates, and your configure or review access.</Card> : null}
    <Card className="mt-6 border-blue-100 bg-blue-50/60 p-4 text-sm leading-6 text-[var(--betanor-text)]">
      KPI targets and current values are entered by authorized staff; the system does not infer financial or statutory measures. Use your approved Ethiopian fiscal-year definition when entering the year. No sample goals or amounts have been added.
    </Card>

    <Card className="mt-6 p-4 sm:p-5">
      <form method="get" className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <label className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">Search strategy and KPI records
          <input name="q" defaultValue={query} maxLength={80} placeholder="Search titles or KPI names" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-normal text-[var(--betanor-text)]" />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">Record status
          <select name="status" defaultValue={status} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-normal text-[var(--betanor-text)]">
            <option value="all">All statuses</option><option value="draft">Draft</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option>
          </select>
        </label>
        <div className="flex items-end gap-2"><Button type="submit">Apply filters</Button><Link className="rounded-lg px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)] hover:bg-blue-50" href="/workspace/kpis">Clear</Link></div>
        <input type="hidden" name="page" value="1" />
      </form>
    </Card>

    {hasQueryError ? <Card role="alert" className="mt-6 border-amber-200 bg-amber-50 p-5"><p className="font-semibold text-[var(--betanor-navy)]">Some strategy data could not be loaded.</p><p className="mt-1 text-sm text-[var(--betanor-muted)]">Refresh the page or ask a system administrator to check KPI permissions.</p></Card> : null}

    {canReadTeam ? <div className="mt-8 space-y-8">
      <section aria-labelledby="strategies-heading">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 id="strategies-heading" className="text-xl font-semibold text-[var(--betanor-navy)]">Strategies</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Top-level plans for the workspace.</p></div>{canConfigure ? <details className="group rounded-xl border border-[var(--betanor-border)] bg-white p-3 sm:max-w-md"><summary className="cursor-pointer list-none text-sm font-semibold text-[var(--betanor-blue)]">＋ Record strategy <span className="float-right transition group-open:rotate-45">＋</span></summary><form action={saveStrategy} className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">Strategy title<input name="title" required maxLength={180} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField /><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Start date<input name="startsOn" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">End date<input name="endsOn" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save draft strategy</Button></form></details> : null}</div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">{strategies.length ? strategies.map((record) => <Card key={record.id} className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[var(--betanor-navy)]">{record.title}</h3><p className="mt-1 text-sm text-[var(--betanor-muted)]">{displayDate(record.starts_on)} – {displayDate(record.ends_on)}</p></div><Badge tone={statusTone(record.status)}>{record.status}</Badge></div>{record.description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{record.description}</p> : null}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><RecordStatusActions entity="strategy" id={record.id} status={record.status} canConfigure={canConfigure} canReview={canReview} />{canConfigure && (record.status !== "active" || canReview) ? <details className="group"><summary className="cursor-pointer list-none rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)]">Update</summary><form action={saveStrategy} className="mt-3 grid min-w-0 gap-3 rounded-lg border border-[var(--betanor-border)] p-3 sm:min-w-80"><input type="hidden" name="id" value={record.id} /><label className="grid gap-1 text-sm font-medium">Strategy title<input name="title" required maxLength={180} defaultValue={record.title} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField value={record.description} /><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Start date<input name="startsOn" type="date" defaultValue={record.starts_on ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">End date<input name="endsOn" type="date" defaultValue={record.ends_on ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save changes</Button></form></details> : null}</div></Card>) : <Card className="p-5 text-sm text-[var(--betanor-muted)] lg:col-span-2">No strategies match these filters.{canConfigure ? " Use Record strategy to begin." : ""}</Card>}</div>
      </section>

      <section aria-labelledby="annual-heading">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 id="annual-heading" className="text-xl font-semibold text-[var(--betanor-navy)]">Annual goals</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Connect each goal to a strategy and assign an owner.</p></div>{canConfigure ? <details className="group rounded-xl border border-[var(--betanor-border)] bg-white p-3 sm:max-w-md"><summary className="cursor-pointer list-none text-sm font-semibold text-[var(--betanor-blue)]">＋ Record annual goal <span className="float-right transition group-open:rotate-45">＋</span></summary><form action={saveAnnualGoal} className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">Strategy<select name="strategyId" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{directoryStrategies.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Goal title<input name="title" required maxLength={180} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField /><label className="grid gap-1 text-sm font-medium">Fiscal year (integer)<input name="fiscalYear" type="number" min="1" max="9999" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} /></label><Button type="submit">Save draft annual goal</Button></form></details> : null}</div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">{annualGoals.length ? annualGoals.map((record) => <Card key={record.id} className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[var(--betanor-navy)]">{record.title}</h3><p className="mt-1 text-sm text-[var(--betanor-muted)]">{strategyNames.get(record.strategy_id) ?? "Strategy"} · FY {record.fiscal_year}{record.owner_id ? ` · ${ownerNames.get(record.owner_id) ?? "Assigned owner"}` : ""}</p></div><Badge tone={statusTone(record.status)}>{record.status}</Badge></div>{record.description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{record.description}</p> : null}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><RecordStatusActions entity="annual_goal" id={record.id} status={record.status} canConfigure={canConfigure} canReview={canReview} />{canConfigure && (record.status !== "active" || canReview) ? <details className="group"><summary className="cursor-pointer list-none rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)]">Update</summary><form action={saveAnnualGoal} className="mt-3 grid min-w-0 gap-3 rounded-lg border border-[var(--betanor-border)] p-3 sm:min-w-80"><input type="hidden" name="id" value={record.id} /><label className="grid gap-1 text-sm font-medium">Strategy<select name="strategyId" required defaultValue={record.strategy_id} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{directoryStrategies.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Goal title<input name="title" required maxLength={180} defaultValue={record.title} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField value={record.description} /><label className="grid gap-1 text-sm font-medium">Fiscal year (integer)<input name="fiscalYear" type="number" min="1" max="9999" required defaultValue={record.fiscal_year} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} value={record.owner_id} /></label><Button type="submit">Save changes</Button></form></details> : null}</div></Card>) : <Card className="p-5 text-sm text-[var(--betanor-muted)] lg:col-span-2">No annual goals match these filters.</Card>}</div>
      </section>

      <section aria-labelledby="department-heading">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 id="department-heading" className="text-xl font-semibold text-[var(--betanor-navy)]">Department goals</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Break annual goals into accountable department results.</p></div>{canConfigure ? <details className="group rounded-xl border border-[var(--betanor-border)] bg-white p-3 sm:max-w-md"><summary className="cursor-pointer list-none text-sm font-semibold text-[var(--betanor-blue)]">＋ Record department goal <span className="float-right transition group-open:rotate-45">＋</span></summary><form action={saveDepartmentGoal} className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">Annual goal<select name="annualGoalId" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{directoryAnnualGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Department<select name="departmentId" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{departments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Goal title<input name="title" required maxLength={180} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField /><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} /></label><Button type="submit">Save draft department goal</Button></form></details> : null}</div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">{departmentGoals.length ? departmentGoals.map((record) => <Card key={record.id} className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[var(--betanor-navy)]">{record.title}</h3><p className="mt-1 text-sm text-[var(--betanor-muted)]">{annualGoalNames.get(record.annual_goal_id) ?? "Annual goal"} · {departmentNames.get(record.department_id) ?? "Department"}{record.owner_id ? ` · ${ownerNames.get(record.owner_id) ?? "Assigned owner"}` : ""}</p></div><Badge tone={statusTone(record.status)}>{record.status}</Badge></div>{record.description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{record.description}</p> : null}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><RecordStatusActions entity="department_goal" id={record.id} status={record.status} canConfigure={canConfigure} canReview={canReview} />{canConfigure && (record.status !== "active" || canReview) ? <details className="group"><summary className="cursor-pointer list-none rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)]">Update</summary><form action={saveDepartmentGoal} className="mt-3 grid min-w-0 gap-3 rounded-lg border border-[var(--betanor-border)] p-3 sm:min-w-80"><input type="hidden" name="id" value={record.id} /><label className="grid gap-1 text-sm font-medium">Annual goal<select name="annualGoalId" required defaultValue={record.annual_goal_id} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{directoryAnnualGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Department<select name="departmentId" required defaultValue={record.department_id} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{departments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Goal title<input name="title" required maxLength={180} defaultValue={record.title} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField value={record.description} /><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} value={record.owner_id} /></label><Button type="submit">Save changes</Button></form></details> : null}</div></Card>) : <Card className="p-5 text-sm text-[var(--betanor-muted)] lg:col-span-2">No department goals match these filters.</Card>}</div>
      </section>

      <section aria-labelledby="initiatives-heading">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 id="initiatives-heading" className="text-xl font-semibold text-[var(--betanor-navy)]">Initiatives</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Track time-bound work that delivers a department goal.</p></div>{canConfigure ? <details className="group rounded-xl border border-[var(--betanor-border)] bg-white p-3 sm:max-w-md"><summary className="cursor-pointer list-none text-sm font-semibold text-[var(--betanor-blue)]">＋ Record initiative <span className="float-right transition group-open:rotate-45">＋</span></summary><form action={saveInitiative} className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">Department goal (optional)<select name="departmentGoalId" defaultValue="" className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department goal linked</option>{directoryDepartmentGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Initiative title<input name="title" required maxLength={180} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField /><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} /></label><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Start date<input name="startsOn" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">End date<input name="endsOn" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save draft initiative</Button></form></details> : null}</div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">{initiatives.length ? initiatives.map((record) => <Card key={record.id} className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[var(--betanor-navy)]">{record.title}</h3><p className="mt-1 text-sm text-[var(--betanor-muted)]">{record.department_goal_id ? departmentGoalNames.get(record.department_goal_id) ?? "Department goal linked" : "Workspace initiative"}{record.owner_id ? ` · ${ownerNames.get(record.owner_id) ?? "Assigned owner"}` : ""}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{displayDate(record.starts_on)} – {displayDate(record.ends_on)}</p></div><Badge tone={statusTone(record.status)}>{record.status}</Badge></div>{record.description ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--betanor-text)]">{record.description}</p> : null}<div className="mt-4 flex flex-wrap items-center justify-between gap-3"><RecordStatusActions entity="initiative" id={record.id} status={record.status} canConfigure={canConfigure} canReview={canReview} />{canConfigure && (record.status !== "active" || canReview) ? <details className="group"><summary className="cursor-pointer list-none rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)]">Update</summary><form action={saveInitiative} className="mt-3 grid min-w-0 gap-3 rounded-lg border border-[var(--betanor-border)] p-3 sm:min-w-80"><input type="hidden" name="id" value={record.id} /><label className="grid gap-1 text-sm font-medium">Department goal (optional)<select name="departmentGoalId" defaultValue={record.department_goal_id ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department goal linked</option>{directoryDepartmentGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Initiative title<input name="title" required maxLength={180} defaultValue={record.title} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField value={record.description} /><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} value={record.owner_id} /></label><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Start date<input name="startsOn" type="date" defaultValue={record.starts_on ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">End date<input name="endsOn" type="date" defaultValue={record.ends_on ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save changes</Button></form></details> : null}</div></Card>) : <Card className="p-5 text-sm text-[var(--betanor-muted)] lg:col-span-2">No initiatives match these filters.</Card>}</div>
      </section>
    </div> : null}

    <section aria-labelledby="kpis-heading" className="mt-9">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 id="kpis-heading" className="text-xl font-semibold text-[var(--betanor-navy)]">Key performance indicators</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Compare a recorded value with its target and period.</p></div>{canConfigure ? <details className="group rounded-xl border border-[var(--betanor-border)] bg-white p-3 sm:max-w-md"><summary className="cursor-pointer list-none text-sm font-semibold text-[var(--betanor-blue)]">＋ Record KPI <span className="float-right transition group-open:rotate-45">＋</span></summary><form action={saveKpi} className="mt-4 grid gap-3"><label className="grid gap-1 text-sm font-medium">KPI name<input name="name" required maxLength={180} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField /><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Unit or measure<input name="unit" required maxLength={80} placeholder="Use the approved measure" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Department<select name="departmentId" defaultValue="" className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Workspace-wide</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Target<input name="targetValue" type="number" step="any" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Current value<input name="currentValue" type="number" step="any" required defaultValue="0" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Annual goal (optional)<select name="annualGoalId" defaultValue="" className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No annual goal linked</option>{directoryAnnualGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Department goal (optional)<select name="departmentGoalId" defaultValue="" className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department goal linked</option>{directoryDepartmentGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} /></label><label className="grid gap-1 text-sm font-medium">Period starts<input name="periodStart" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Period ends<input name="periodEnd" type="date" className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save draft KPI</Button></form></details> : null}</div>

      {kpis.length ? <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{kpis.map((kpi) => {
        const target = Number(kpi.target_value ?? 0);
        const current = Number(kpi.current_value ?? 0);
        const progress = target > 0 ? Math.max(0, Math.min(100, Math.round((current / target) * 100))) : 0;
        const departmentLabel = kpi.department_id ? departmentNames.get(kpi.department_id) ?? "Department" : "Workspace-wide";
        const ownerLabel = kpi.owner_id ? ownerNames.get(kpi.owner_id) ?? (kpi.owner_id === access.userId ? "Assigned to you" : "Assigned owner") : "No owner assigned";
        return <Card key={kpi.id} className="p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-[var(--betanor-navy)]">{kpi.name}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{departmentLabel} · {ownerLabel}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">{displayDate(kpi.period_start)} – {displayDate(kpi.period_end)}</p></div><Badge tone={statusTone(kpi.status)}>{kpi.status}</Badge></div>{kpi.description ? <p className="mt-3 text-sm leading-5 text-[var(--betanor-text)]">{kpi.description}</p> : null}<div className="mt-5 flex items-end justify-between"><p className="text-2xl font-semibold text-[var(--betanor-navy)]">{numberText(kpi.current_value)}</p><p className="text-xs text-[var(--betanor-muted)]">of {numberText(kpi.target_value)} {kpi.unit}</p></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[var(--betanor-blue)]" style={{ width: `${progress}%` }} /></div><p className="mt-2 text-right text-xs font-semibold text-[var(--betanor-blue)]">{progress}%</p><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><RecordStatusActions entity="kpi" id={kpi.id} status={kpi.status} canConfigure={canConfigure} canReview={canReview} />{canConfigure && (kpi.status !== "active" || canReview) ? <details className="group"><summary className="cursor-pointer list-none rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm font-semibold text-[var(--betanor-blue)]">Update</summary><form action={saveKpi} className="mt-3 grid min-w-0 gap-3 rounded-lg border border-[var(--betanor-border)] p-3 sm:min-w-80"><input type="hidden" name="id" value={kpi.id} /><label className="grid gap-1 text-sm font-medium">KPI name<input name="name" required maxLength={180} defaultValue={kpi.name} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><DescriptionField value={kpi.description} /><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Unit<input name="unit" required maxLength={80} defaultValue={kpi.unit} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Department<select name="departmentId" defaultValue={kpi.department_id ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Workspace-wide</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Target<input name="targetValue" type="number" step="any" defaultValue={kpi.target_value ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Current value<input name="currentValue" type="number" step="any" required defaultValue={kpi.current_value} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Annual goal<select name="annualGoalId" defaultValue={kpi.annual_goal_id ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No annual goal linked</option>{directoryAnnualGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Department goal<select name="departmentGoalId" defaultValue={kpi.department_goal_id ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No department goal linked</option>{directoryDepartmentGoals.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Owner<EmployeeSelect owners={owners} value={kpi.owner_id} /></label><label className="grid gap-1 text-sm font-medium">Period starts<input name="periodStart" type="date" defaultValue={kpi.period_start ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label><label className="grid gap-1 text-sm font-medium">Period ends<input name="periodEnd" type="date" defaultValue={kpi.period_end ?? ""} className="min-h-10 rounded-lg border border-[var(--betanor-border)] px-3 text-sm" /></label></div><Button type="submit">Save changes</Button></form></details> : null}</div></Card>;
      })}</div> : <Card className="mt-4 p-6"><p className="font-semibold text-[var(--betanor-navy)]">No KPIs match these filters.</p><p className="mt-2 text-sm leading-6 text-[var(--betanor-muted)]">{canConfigure ? "Record an approved measure and its target to begin." : "Ask management to assign or publish a KPI for you."}</p></Card>}
    </section>

    {(hasPrevious || hasNext) ? <nav aria-label="Strategy and KPI pages" className="mt-8 flex items-center justify-between"><Link aria-disabled={!hasPrevious} className={`rounded-lg border border-[var(--betanor-border)] px-4 py-2 text-sm font-semibold ${hasPrevious ? "text-[var(--betanor-blue)] hover:bg-blue-50" : "pointer-events-none text-slate-400"}`} href={hasPrevious ? pager(pageNumber - 1) : "#"}>← Previous</Link><p className="text-sm text-[var(--betanor-muted)]">Page {pageNumber}</p><Link aria-disabled={!hasNext} className={`rounded-lg border border-[var(--betanor-border)] px-4 py-2 text-sm font-semibold ${hasNext ? "text-[var(--betanor-blue)] hover:bg-blue-50" : "pointer-events-none text-slate-400"}`} href={hasNext ? pager(pageNumber + 1) : "#"}>Next →</Link></nav> : null}
  </main>;
}
