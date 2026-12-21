import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RfqRegister, type RfqRow } from "@/components/rfqs/rfq-register";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 10;
const statuses = ["draft", "submitted", "in_review", "approved", "rejected", "cancelled"];

export default async function RfqsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; archived?: string; page?: string; error?: string; saved?: string }> }) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const access = await resolveWorkspace(supabase);
  const canWrite = access.isActive && access.hasStaffRole && access.permissions.has("rfq.write");
  const canRead = access.isActive && access.hasStaffRole && (canWrite || access.permissions.has("rfq.read"));
  const workspaceId = access.workspaceId;
  const search = (params.q ?? "").trim().slice(0, 100).replace(/[,%().:*_=!\\]/g, " ").replace(/\s+/g, " ");
  const status = params.status && statuses.includes(params.status) ? params.status : "all";
  const showArchived = params.archived === "1";
  const page = Math.min(5000, Math.max(1, Number(params.page) || 1));
  let query = supabase.from("rfq_requests").select("id,reference,requester_name,requester_email,requester_phone,organization,request_type,requirements,timeline,currency_code,status,customer_id,archived_at,created_at,customers(name)", { count: "exact" });
  if (workspaceId) query = query.eq("workspace_id", workspaceId);
  if (status !== "all") query = query.eq("status", status);
  query = showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (search) query = query.or(`reference.ilike.%${search}%,organization.ilike.%${search}%,requester_name.ilike.%${search}%`);
  const [{ data: rfqs, error, count }, customerResult] = await Promise.all([
    canRead && workspaceId ? query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE) : Promise.resolve({ data: [], error: null, count: 0 }),
    canWrite && workspaceId ? supabase.from("customers").select("id,name").eq("workspace_id", workspaceId).is("archived_at", null).order("name").limit(300) : Promise.resolve({ data: [], error: null }),
  ]);
  const baseRows = ((rfqs ?? []).slice(0, PAGE_SIZE)) as Omit<RfqRow, "items">[];
  const rfqIds = baseRows.map((row) => row.id);
  const { data: itemRows } = canRead && rfqIds.length ? await supabase.from("rfq_items").select("id,rfq_id,line_number,description,quantity,unit,unit_price,specifications,created_at").in("rfq_id", rfqIds).order("line_number", { ascending: true }).order("created_at", { ascending: true }) : { data: [] };
  const itemMap = new Map<string, RfqRow["items"]>();
  for (const item of (itemRows ?? []) as Array<RfqRow["items"][number] & { rfq_id: string }>) {
    const current = itemMap.get(item.rfq_id) ?? [];
    current.push(item);
    itemMap.set(item.rfq_id, current);
  }
  const rows = baseRows.map((row) => ({ ...row, items: itemMap.get(row.id) ?? [] })) as RfqRow[];
  const customers = customerResult.data ?? [];

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales · Commercial</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Requests for quotation</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Review incoming requirements, maintain requester details, qualify them, and keep closed requests in a recoverable archive.</p></div><Badge tone="info">{access.workspace?.name ?? "Workspace-scoped"}</Badge></div>
    {params.error ? <Card role="alert" className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{params.error === "access" ? "Your account does not have permission for this RFQ action." : params.error === "validation" ? "Check requester details, currency, and item descriptions, quantities, and prices." : params.error === "items" ? "The RFQ details were saved, but the item schedule could not be saved. Please retry or contact an administrator." : params.error === "status" ? "That RFQ status transition is no longer available." : params.error === "archive" ? "Only rejected or cancelled requests can be archived or restored." : "The request could not be saved. Review the fields and try again."}</Card> : params.saved ? <Card role="status" className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Request saved.</Card> : null}
    {!canRead || !workspaceId ? <Card className="mt-7 p-6 text-sm text-[var(--betanor-muted)]">RFQ access is required.</Card> : <><Card className="mt-7 p-4"><form method="get" className="grid gap-3 sm:grid-cols-[1fr_180px_auto_auto] sm:items-end"><div><label htmlFor="rfq-search" className="text-sm font-semibold text-[var(--betanor-navy)]">Search requests</label><Input id="rfq-search" name="q" defaultValue={search} placeholder="Reference, organization, requester" className="mt-1"/></div><div><label htmlFor="rfq-status" className="text-sm font-semibold text-[var(--betanor-navy)]">Status</label><select id="rfq-status" name="status" defaultValue={status} className="mt-1 min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="all">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></div><label className="flex min-h-10 items-center gap-2 text-sm"><input name="archived" type="checkbox" value="1" defaultChecked={showArchived}/>Archived only</label><div className="flex gap-2"><Button type="submit">Filter</Button><a href="/workspace/rfqs" className="self-center text-sm font-semibold text-[var(--betanor-muted)]">Clear</a></div></form></Card>{error ? <Card role="alert" className="mt-5 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">RFQ records could not be loaded. Verify your role and refresh.</Card> : <RfqRegister rows={rows} customers={customers} canWrite={canWrite} search={search} status={status === "all" ? "" : status} showArchived={showArchived} page={page} hasPrevious={page > 1} hasNext={(count ?? 0) > page * PAGE_SIZE}/>}</>}
  </main>;
}
