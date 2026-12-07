import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CrmRecordManager, CrmSearch, type CrmContact, type CrmCustomer, type CrmLead, type CrmOpportunity, type CrmKind } from "@/components/crm/crm-record-manager";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 10;
const MAX_PAGE = 5000;

function cleanSearch(value: string | undefined) {
  return (value ?? "").trim().slice(0, 100).replace(/[,%()_*\\]/g, " ").replace(/\s+/g, " ");
}

function pageNumber(value: string | undefined) {
  return Math.min(MAX_PAGE, Math.max(1, Number(value) || 1));
}

function activeFilter<T extends { is(column: string, value: null): T; not(column: string, operator: "is", value: null): T }>(query: T, showArchived: boolean) {
  return showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
}

export default async function CrmPage({ searchParams }: { searchParams: Promise<{ q?: string; archived?: string; customerPage?: string; contactPage?: string; leadPage?: string; opportunityPage?: string; error?: string; saved?: string }> }) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const access = await resolveWorkspace(supabase);
  const canRead = access.isActive && access.hasStaffRole && (access.permissions.has("crm.read") || access.permissions.has("crm.write"));
  const canWrite = canRead && access.permissions.has("crm.write");
  const workspaceId = access.workspaceId;
  const search = cleanSearch(params.q);
  const showArchived = params.archived === "1";
  const pages: Record<CrmKind, number> = {
    customer: pageNumber(params.customerPage), contact: pageNumber(params.contactPage), lead: pageNumber(params.leadPage), opportunity: pageNumber(params.opportunityPage),
  };
  const from = (kind: CrmKind) => (pages[kind] - 1) * PAGE_SIZE;
  const customerQuery = workspaceId && canRead
    ? activeFilter(supabase.from("customers").select("id,name,legal_name,email,phone,address,city,sub_city,woreda,tin,vat_registration_number,status,archived_at,created_at", { count: "exact" }).eq("workspace_id", workspaceId).order("created_at", { ascending: false }), showArchived)
    : null;
  const contactQuery = workspaceId && canRead
    ? activeFilter(supabase.from("customer_contacts").select("id,customer_id,first_name,last_name,title,email,phone,is_primary,archived_at,created_at,customers!inner(name,workspace_id)", { count: "exact" }).eq("customers.workspace_id", workspaceId).order("created_at", { ascending: false }), showArchived)
    : null;
  const leadQuery = workspaceId && canRead
    ? activeFilter(supabase.from("leads").select("id,title,source,description,status,priority,estimated_value,currency_code,archived_at,created_at,customers(name)", { count: "exact" }).eq("workspace_id", workspaceId).order("created_at", { ascending: false }), showArchived)
    : null;
  const opportunityQuery = workspaceId && canRead
    ? activeFilter(supabase.from("opportunities").select("id,title,stage,expected_value,currency_code,expected_close_on,status,archived_at,created_at,customers(name)", { count: "exact" }).eq("workspace_id", workspaceId).order("created_at", { ascending: false }), showArchived)
    : null;

  const [customersResult, contactsResult, leadsResult, opportunitiesResult, customerOptionsResult] = await Promise.all([
    customerQuery ? (search ? customerQuery.ilike("name", `%${search}%`) : customerQuery).range(from("customer"), from("customer") + PAGE_SIZE) : Promise.resolve({ data: [], count: 0, error: null }),
    contactQuery ? (search ? contactQuery.ilike("first_name", `%${search}%`) : contactQuery).range(from("contact"), from("contact") + PAGE_SIZE) : Promise.resolve({ data: [], count: 0, error: null }),
    leadQuery ? (search ? leadQuery.ilike("title", `%${search}%`) : leadQuery).range(from("lead"), from("lead") + PAGE_SIZE) : Promise.resolve({ data: [], count: 0, error: null }),
    opportunityQuery ? (search ? opportunityQuery.ilike("title", `%${search}%`) : opportunityQuery).range(from("opportunity"), from("opportunity") + PAGE_SIZE) : Promise.resolve({ data: [], count: 0, error: null }),
    canWrite && workspaceId ? supabase.from("customers").select("id,name").eq("workspace_id", workspaceId).is("archived_at", null).order("name").limit(300) : Promise.resolve({ data: [], error: null }),
  ]);

  const rows = {
    customer: ((customersResult.data ?? []) as CrmCustomer[]).slice(0, PAGE_SIZE),
    contact: ((contactsResult.data ?? []) as CrmContact[]).slice(0, PAGE_SIZE),
    lead: ((leadsResult.data ?? []) as CrmLead[]).slice(0, PAGE_SIZE),
    opportunity: ((opportunitiesResult.data ?? []) as CrmOpportunity[]).slice(0, PAGE_SIZE),
  };
  const customerOptions = (customerOptionsResult.data ?? []) as Array<{ id: string; name: string }>;
  const errors = [customersResult.error, contactsResult.error, leadsResult.error, opportunitiesResult.error].filter(Boolean);
  const savedLabel = params.saved ? `${params.saved[0]?.toUpperCase()}${params.saved.slice(1)} record saved.` : "";

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales · CRM</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Customer relationships</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Manage organizations, contacts, qualified leads, and sales opportunities with clear ownership of every record.</p></div><Badge tone="info">{access.workspace?.name ?? "Workspace-scoped"}</Badge></div>
    {params.error ? <Card role="alert" className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{params.error === "access" ? "Your account does not have permission to make that change." : params.error === "validation" ? "Check the required details, linked customer, email, and amount, then try again." : params.error === "archive" || params.error === "restore" ? "The archive or restore action could not be completed. Refresh the register and retry." : "This CRM record could not be saved. Check the record and your access, then retry."}</Card> : params.saved ? <Card role="status" className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{savedLabel}</Card> : null}
    {!canRead || !workspaceId ? <Card className="mt-7 p-6 text-sm text-[var(--betanor-muted)]">CRM access is required. Ask an administrator to assign CRM read or write access.</Card> : <>
      <div className="mt-7"><CrmSearch search={search} showArchived={showArchived}/></div>
      {errors.length ? <Card role="alert" className="mt-5 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Some CRM lists could not be loaded. Check the database permissions and refresh the page.</Card> : null}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{(["customer", "contact", "lead", "opportunity"] as CrmKind[]).map((kind) => <a key={kind} href={`#${kind === "contact" ? "contacts" : kind === "opportunity" ? "opportunities" : `${kind}s`}`} className="rounded-xl border border-[var(--betanor-border)] bg-white p-4 transition hover:border-[var(--betanor-blue)]"><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">{kind === "contact" ? "Contacts" : `${kind[0]?.toUpperCase()}${kind.slice(1)}s`}</p><p className="mt-2 text-2xl font-semibold text-[var(--betanor-navy)]">{kind === "customer" ? customersResult.count ?? 0 : kind === "contact" ? contactsResult.count ?? 0 : kind === "lead" ? leadsResult.count ?? 0 : opportunitiesResult.count ?? 0}</p></a>)}</div>
      <div className="mt-7 grid gap-6 xl:grid-cols-2"><CrmRecordManager kind="customer" title="Customers" rows={rows.customer} customers={customerOptions} canWrite={canWrite} canRead page={pages.customer} hasPrevious={pages.customer > 1} hasNext={(customersResult.count ?? 0) > pages.customer * PAGE_SIZE} search={search} showArchived={showArchived}/><CrmRecordManager kind="contact" title="Customer contacts" rows={rows.contact} customers={customerOptions} canWrite={canWrite} canRead page={pages.contact} hasPrevious={pages.contact > 1} hasNext={(contactsResult.count ?? 0) > pages.contact * PAGE_SIZE} search={search} showArchived={showArchived}/><CrmRecordManager kind="lead" title="Leads" rows={rows.lead} customers={customerOptions} canWrite={canWrite} canRead page={pages.lead} hasPrevious={pages.lead > 1} hasNext={(leadsResult.count ?? 0) > pages.lead * PAGE_SIZE} search={search} showArchived={showArchived}/><CrmRecordManager kind="opportunity" title="Opportunities" rows={rows.opportunity} customers={customerOptions} canWrite={canWrite} canRead page={pages.opportunity} hasPrevious={pages.opportunity > 1} hasNext={(opportunitiesResult.count ?? 0) > pages.opportunity * PAGE_SIZE} search={search} showArchived={showArchived}/></div>
    </>}
  </main>;
}
