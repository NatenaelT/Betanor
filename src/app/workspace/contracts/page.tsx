import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ContractRegister, type ContractRow } from "@/components/contracts/contract-register";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 10;
const statuses = ["draft", "submitted", "in_review", "approved", "rejected", "cancelled"];

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; archived?: string; page?: string; error?: string; saved?: string }> }) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const access = await resolveWorkspace(supabase);
  const canCreate = access.isActive && access.hasStaffRole && access.permissions.has("contract.create");
  const canEdit = access.isActive && access.hasStaffRole && access.permissions.has("contract.edit");
  const canApprove = access.isActive && access.hasStaffRole && access.permissions.has("contract.approve");
  const canRead = access.isActive && access.hasStaffRole && (canCreate || canEdit || canApprove || access.permissions.has("contract.read"));
  const workspaceId = access.workspaceId;
  const search = (params.q ?? "").trim().slice(0, 100).replace(/[,%()_*\\]/g, " ").replace(/\s+/g, " ");
  const status = params.status && statuses.includes(params.status) ? params.status : "all";
  const showArchived = params.archived === "1";
  const page = Math.min(5000, Math.max(1, Number(params.page) || 1));
  let query = supabase.from("contracts").select("id,contract_number,title,status,starts_on,ends_on,value_amount,currency_code,contract_language,governing_law,place_of_execution,supplier_tin,customer_tin,expiry_notice_days,customer_id,quotation_id,archived_at,customers(name)", { count: "exact" });
  if (workspaceId) query = query.eq("workspace_id", workspaceId);
  if (status !== "all") query = query.eq("status", status);
  query = showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (search) query = query.ilike("title", `%${search}%`);
  const [{ data: contracts, error, count }, customerResult, quotationResult] = await Promise.all([
    canRead && workspaceId ? query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE) : Promise.resolve({ data: [], error: null, count: 0 }),
    canCreate || canEdit ? supabase.from("customers").select("id,name").eq("workspace_id", workspaceId ?? "").is("archived_at", null).order("name").limit(300) : Promise.resolve({ data: [], error: null }),
    canCreate || canEdit ? supabase.from("quotations").select("id,quotation_number,title").eq("workspace_id", workspaceId ?? "").eq("status", "approved").is("archived_at", null).order("created_at", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
  ]);
  const rows = ((contracts ?? []).slice(0, PAGE_SIZE)) as ContractRow[];
  const customers = customerResult.data ?? [];
  const quotations = quotationResult.data ?? [];

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales · Commercial</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Contracts</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Manage Ethiopian commercial agreements with customer and quotation links, terms, TINs, approval, and expiry notice details.</p></div><Badge tone="info">{access.workspace?.legal_name ?? "Betanor"}</Badge></div>
    {params.error ? <Card role="alert" className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{params.error === "access" ? "Your account does not have permission for this contract action." : params.error === "validation" ? "Check the title, dates, value, currency, customer and approved quotation." : params.error === "status" ? "That contract status action is no longer available." : params.error === "archive" ? "Only contract drafts can be archived or restored." : "The contract could not be saved. Review the fields and try again."}</Card> : params.saved ? <Card role="status" className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Contract saved.</Card> : null}
    {!canRead || !workspaceId ? <Card className="mt-7 p-6 text-sm text-[var(--betanor-muted)]">Contract access is required.</Card> : <><Card className="mt-7 p-4"><form method="get" className="grid gap-3 sm:grid-cols-[1fr_180px_auto_auto] sm:items-end"><div><label htmlFor="contract-search" className="text-sm font-semibold text-[var(--betanor-navy)]">Search contracts</label><Input id="contract-search" name="q" defaultValue={search} placeholder="Search by title" className="mt-1"/></div><div><label htmlFor="contract-status" className="text-sm font-semibold text-[var(--betanor-navy)]">Status</label><select id="contract-status" name="status" defaultValue={status} className="mt-1 min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="all">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></div><label className="flex min-h-10 items-center gap-2 text-sm"><input name="archived" type="checkbox" value="1" defaultChecked={showArchived}/>Archived only</label><div className="flex gap-2"><Button type="submit">Filter</Button><a href="/workspace/contracts" className="self-center text-sm font-semibold text-[var(--betanor-muted)]">Clear</a></div></form></Card>{error ? <Card role="alert" className="mt-5 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Contract records could not be loaded. Verify your role and refresh.</Card> : <ContractRegister rows={rows} customers={customers} quotations={quotations} canCreate={canCreate} canEdit={canEdit} canApprove={canApprove} search={search} status={status === "all" ? "" : status} showArchived={showArchived} page={page} hasPrevious={page > 1} hasNext={(count ?? 0) > page * PAGE_SIZE}/>}</>}
  </main>;
}
