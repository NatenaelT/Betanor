import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import { PageControls } from "@/components/ui/page-controls";
import { SupportRealtimeBridge } from "@/components/support/support-realtime-bridge";
import { SupportRecordManager } from "@/components/support/support-record-manager";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

// These support relations are introduced by the paired feature migration.
/* eslint-disable @typescript-eslint/no-explicit-any */

type SupportView = {
  title: string;
  table: string;
  fields: string[];
  searchFields: string[];
  uuidSearchFields?: string[];
  permission?: string;
  statusFilter?: { column: string; options: string[]; boolean?: boolean };
};

const views: Record<string, SupportView> = {
  customers: {
    title: "Customers",
    table: "support_contracts",
    fields: ["code", "title", "customer_id", "project_id", "status"],
    searchFields: ["code", "title"],
  },
  contracts: {
    title: "Support contracts",
    table: "support_contracts",
    fields: ["code", "title", "customer_id", "project_id", "sla_id", "service_scope", "remote_support", "onsite_support", "status", "starts_on", "ends_on"],
    searchFields: ["code", "title"],
    permission: "support.manage_contracts",
    statusFilter: { column: "status", options: ["draft", "active", "suspended", "expired", "closed"] },
  },
  tickets: {
    title: "Support tickets",
    table: "support_tickets",
    fields: ["ticket_number", "title", "customer_id", "priority", "status", "assigned_employee_id", "resolution_due_at"],
    searchFields: ["ticket_number", "title", "category"],
    statusFilter: {
      column: "status",
      options: ["New", "Acknowledged", "Assigned", "In Progress", "Waiting for Customer", "Waiting for Internal Team", "Scheduled Remote Session", "Scheduled On-Site Visit", "Resolved", "Closed", "Reopened", "Cancelled"],
    },
  },
  remote: {
    title: "Remote support",
    table: "support_sessions",
    fields: ["ticket_id", "session_type", "starts_at", "ends_at", "provider", "status", "work_log"],
    searchFields: ["session_type", "provider", "status", "work_log"],
    uuidSearchFields: ["ticket_id"],
    statusFilter: { column: "status", options: ["scheduled", "in_progress", "completed", "cancelled"] },
  },
  onsite: {
    title: "On-site support",
    table: "support_schedule_entries",
    fields: ["title", "customer_id", "project_id", "assigned_employee_id", "scheduled_for", "weekday", "starts_at", "ends_at", "location", "entry_type"],
    searchFields: ["title", "location", "entry_type"],
    permission: "support.manage_schedule",
  },
  assets: {
    title: "Asset management",
    table: "support_assets",
    fields: ["asset_tag", "asset_type", "customer_id", "project_id", "brand", "model", "serial_number", "operating_system", "location", "installed_on", "notes", "status"],
    searchFields: ["asset_tag", "asset_type", "brand", "model", "serial_number", "location"],
    permission: "support.manage_assets",
    statusFilter: { column: "status", options: ["active", "repair", "retired", "lost"] },
  },
  lifecycle: {
    title: "Onboarding / offboarding",
    table: "support_lifecycle_records",
    fields: ["employee_name", "employee_email", "customer_id", "project_id", "lifecycle_type", "status", "due_on", "checklist"],
    searchFields: ["employee_name", "employee_email", "lifecycle_type", "status"],
    permission: "support.manage_assets",
    statusFilter: { column: "status", options: ["pending", "in_progress", "completed", "cancelled"] },
  },
  calendar: {
    title: "Support schedule / calendar",
    table: "support_schedule_entries",
    fields: ["title", "customer_id", "project_id", "assigned_employee_id", "scheduled_for", "weekday", "starts_at", "ends_at", "location", "entry_type"],
    searchFields: ["title", "location", "entry_type"],
  },
  tasks: {
    title: "Support tasks",
    table: "support_task_links",
    fields: ["task_id", "ticket_id", "customer_id", "created_at"],
    searchFields: [],
    uuidSearchFields: ["task_id", "ticket_id"],
  },
  documents: {
    title: "Support documents",
    table: "document_links",
    fields: ["document_id", "entity_type", "entity_id", "created_at"],
    searchFields: [],
    uuidSearchFields: ["document_id", "entity_id"],
  },
  sla: {
    title: "SLA tracking",
    table: "support_sla_policies",
    fields: ["name", "first_response_minutes", "resolution_minutes", "support_hours", "is_active"],
    searchFields: ["name"],
    permission: "support.manage_contracts",
    statusFilter: { column: "is_active", options: ["active", "inactive"], boolean: true },
  },
  activity: {
    title: "Activity history",
    table: "support_ticket_events",
    fields: ["ticket_id", "event_type", "body", "actor_profile_id", "created_at"],
    searchFields: ["event_type", "body"],
  },
  reports: {
    title: "Reports",
    table: "support_tickets",
    fields: ["ticket_number", "priority", "status", "created_at", "resolved_at"],
    searchFields: ["ticket_number", "priority", "status"],
    permission: "support.view_reports",
    statusFilter: { column: "status", options: ["New", "Acknowledged", "Assigned", "In Progress", "Waiting for Customer", "Waiting for Internal Team", "Scheduled Remote Session", "Scheduled On-Site Visit", "Resolved", "Closed", "Reopened", "Cancelled"] },
  },
};

const managerPermissions: Record<string, string> = {
  contracts: "support.manage_contracts",
  assets: "support.manage_assets",
  lifecycle: "support.manage_assets",
  onsite: "support.manage_schedule",
  calendar: "support.manage_schedule",
  sla: "support.manage_contracts",
};

const PAGE_SIZE = 50;
const text = (value: unknown) =>
  value == null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
const first = (value?: string | string[]) => Array.isArray(value) ? value[0] : value;

function pageHref(section: string, page: number, query: string, status: string) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  if (query) params.set("q", query);
  if (status) params.set("status", status);
  return "/workspace/support/" + section + "?" + params.toString();
}

export default async function SupportSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ page?: string | string[]; q?: string | string[]; status?: string | string[] }>;
}) {
  const [{ section }, filters] = await Promise.all([params, searchParams]);
  const view = views[section];
  if (!view) notFound();

  const rawPage = Number(first(filters.page));
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(5000, Math.floor(rawPage))) : 1;
  const queryText = (first(filters.q) ?? "")
    .replace(/[^\p{L}\p{N}\s@._/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const candidateStatus = first(filters.status) ?? "";
  const status = view.statusFilter?.options.includes(candidateStatus) ? candidateStatus : "";

  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !(access.permissions.has("support.read") || access.permissions.has("support.view_all") || access.permissions.has("support.create") || access.permissions.has("support.respond"))) {
    redirect("/workspace");
  }
  if (view.permission && !access.permissions.has(view.permission) && !access.permissions.has("support.view_all")) {
    redirect("/workspace/support");
  }

  const db = supabase as any;
  const selectFields = view.table === "document_links" ? view.fields : ["id", ...view.fields];
  let dataQuery = db.from(view.table)
    .select(selectFields.join(","))
    .range((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE);
  if (!["support_ticket_events", "support_task_links", "document_links", "support_sessions"].includes(view.table)) {
    dataQuery = dataQuery.eq("workspace_id", access.workspaceId);
  }
  if (view.table === "support_ticket_events") {
    dataQuery = dataQuery.order("created_at", { ascending: false });
  } else if (view.table === "document_links") {
    dataQuery = dataQuery.eq("entity_type", "support_ticket").order("created_at", { ascending: false });
  } else {
    dataQuery = dataQuery.order("created_at", { ascending: false });
  }
  if (queryText && view.searchFields.length) {
    const searchTerms = view.searchFields.map((field) => field + ".ilike.%" + queryText + "%");
    const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryText);
    if (validUuid) {
      searchTerms.push(...(view.uuidSearchFields ?? []).map((field) => field + ".eq." + queryText));
    }
    dataQuery = dataQuery.or(searchTerms.join(","));
  } else if (queryText && view.uuidSearchFields?.length) {
    const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryText);
    if (validUuid) {
      dataQuery = dataQuery.or(view.uuidSearchFields.map((field) => field + ".eq." + queryText).join(","));
    } else {
      dataQuery = dataQuery.eq(view.uuidSearchFields[0], "00000000-0000-0000-0000-000000000000");
    }
  }
  if (status && view.statusFilter) {
    dataQuery = dataQuery.eq(view.statusFilter.column, view.statusFilter.boolean ? status === "active" : status);
  }

  const { data, error } = await dataQuery;
  const hasNextPage = (data?.length ?? 0) > PAGE_SIZE;
  const rows = (data ?? []).slice(0, PAGE_SIZE);
  const canCreate = section === "tickets" && access.permissions.has("support.create");
  const managerPermission = managerPermissions[section];
  const canManageRecords = Boolean(managerPermission && access.permissions.has(managerPermission));
  const supportsRecordManagement = ["contracts", "assets", "lifecycle", "onsite", "calendar", "sla"].includes(section);
  const canAssignEmployees = access.permissions.has("hr.read") || access.permissions.has("hr.manage") || access.permissions.has("users.manage");
  const optionResults = supportsRecordManagement ? await Promise.all([
    db.from("customers").select("id,name").eq("workspace_id", access.workspaceId).order("name").limit(300),
    db.from("projects").select("id,name,project_code").eq("workspace_id", access.workspaceId).order("created_at", { ascending: false }).limit(300),
    db.from("support_sla_policies").select("id,name").eq("workspace_id", access.workspaceId).order("name").limit(100),
    canAssignEmployees ? db.from("employees").select("id,first_name,last_name,employee_number").eq("workspace_id", access.workspaceId).order("first_name").limit(300) : Promise.resolve({ data: [] }),
  ]) : [];
  const [customerResult, projectResult, slaResult, employeeResult] = optionResults as any[];
  const customers = (customerResult?.data ?? []).map((item: any) => ({ id: item.id, label: item.name }));
  const projects = (projectResult?.data ?? []).map((item: any) => ({ id: item.id, label: `${item.project_code ? item.project_code + " · " : ""}${item.name}` }));
  const slas = (slaResult?.data ?? []).map((item: any) => ({ id: item.id, label: item.name }));
  const employees = (employeeResult?.data ?? []).map((item: any) => ({ id: item.id, label: `${item.employee_number ? item.employee_number + " · " : ""}${item.first_name} ${item.last_name}` }));

  return (
    <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
      <SupportRealtimeBridge workspaceId={access.workspaceId} />
      <Link href="/workspace/support" className="text-sm font-semibold text-[var(--betanor-blue)]">← Support dashboard</Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold tracking-[.14em] text-[var(--betanor-blue)] uppercase">RTSL · Managed support</p>
          <h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">{view.title}</h1>
          <p className="mt-2 text-sm text-[var(--betanor-muted)]">Search and filter records you are authorized to access. Lists load 50 records at a time.</p>
        </div>
        <div className="flex flex-wrap gap-2">{supportsRecordManagement ? <SupportRecordManager section={section === "onsite" || section === "calendar" ? "schedule" : section} customers={customers} projects={projects} slas={slas} employees={employees} canManage={canManageRecords} canAssignEmployees={canAssignEmployees} /> : null}{canCreate ? <Link href="/workspace/support/tickets/new" className="rounded-lg bg-[var(--betanor-blue)] px-4 py-2.5 text-sm font-semibold text-white">＋ Create ticket</Link> : null}</div>
      </div>

      <Card className="mt-6 p-4 sm:p-5">
        <form method="get" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,240px)_auto_auto] sm:items-end">
          <label className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">
            Search {view.title.toLowerCase()}
            <input name="q" type="search" maxLength={80} defaultValue={queryText} placeholder="Reference, title, or keyword" className="min-h-11 rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-normal text-[var(--betanor-text)]" />
          </label>
          {view.statusFilter ? (
            <label className="grid gap-1 text-xs font-semibold text-[var(--betanor-muted)]">
              Status
              <select name="status" defaultValue={status} className="min-h-11 rounded-lg border border-[var(--betanor-border)] px-3 text-sm font-normal text-[var(--betanor-text)]">
                <option value="">All statuses</option>
                {view.statusFilter.options.map((option) => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
              </select>
            </label>
          ) : null}
          <button type="submit" className="min-h-11 rounded-lg bg-[var(--betanor-blue)] px-4 text-sm font-semibold text-white">Apply filters</button>
          {(queryText || status) ? <Link href={"/workspace/support/" + section} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--betanor-border)] px-4 text-sm font-semibold text-[var(--betanor-navy)]">Clear</Link> : null}
        </form>
      </Card>

      {error ? (
        <Card className="mt-6 p-5 text-sm text-amber-800">These records could not be loaded. Check the support database migration and your access permissions.</Card>
      ) : rows.length ? (
        <Card className="mt-4 overflow-hidden">
          <div role="region" aria-label={view.title + " table; scroll horizontally on small screens"} tabIndex={0} className="overflow-x-auto overscroll-x-contain touch-pan-x">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>{view.fields.map((field) => <th key={field} className="px-4 py-3">{field.replaceAll("_", " ")}</th>)}{supportsRecordManagement ? <th className="sticky right-0 bg-slate-50 px-4 py-3 text-right">Actions</th> : null}</tr>
              </thead>
              <tbody>
                {rows.map((row: any, index: number) => (
                  <tr key={row.id ?? String(row.document_id) + "-" + index} className="border-b last:border-0">
                    {view.fields.map((field, fieldIndex) => (
                      <td key={field} className="max-w-72 px-4 py-3 text-[var(--betanor-text)]">
                        {field === "ticket_number" && row.id
                          ? <Link className="font-semibold text-[var(--betanor-blue)] hover:underline" href={"/workspace/support/tickets/" + row.id}>{text(row[field])}</Link>
                          : <span className={fieldIndex === 0 ? "font-medium" : ""}>{text(row[field])}</span>}
                      </td>
                    ))}
                    {supportsRecordManagement ? <td className="sticky right-0 border-b bg-white px-3 py-2 text-right"><SupportRecordManager section={section === "onsite" || section === "calendar" ? "schedule" : section} record={row} customers={customers} projects={projects} slas={slas} employees={employees} canManage={canManageRecords} canAssignEmployees={canAssignEmployees} /></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PageControls
            page={page}
            hasPrevious={page > 1}
            hasNext={hasNextPage}
            hrefForPage={(next) => pageHref(section, next, queryText, status)}
          />
        </Card>
      ) : (
        <Card className="mt-4 p-8 text-center text-sm text-[var(--betanor-muted)]">
          {queryText || status ? "No records match these filters." : "No " + view.title.toLowerCase() + " records yet."}
          {canCreate && !queryText && !status ? <div className="mt-3"><Link href="/workspace/support/tickets/new" className="font-semibold text-[var(--betanor-blue)]">Create the first support ticket →</Link></div> : null}
        </Card>
      )}
    </main>
  );
}
