import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QuotationRegister, type QuotationLine, type QuotationRow } from "@/components/quotations/quotation-register";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 10;
const statuses = ["draft", "submitted", "in_review", "approved", "rejected", "cancelled"];

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; archived?: string; page?: string; error?: string; saved?: string }> }) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const access = await resolveWorkspace(supabase);
  const canCreate = access.isActive && access.hasStaffRole && access.permissions.has("quotation.create");
  const canEdit = access.isActive && access.hasStaffRole && access.permissions.has("quotation.edit");
  const canApprove = access.isActive && access.hasStaffRole && access.permissions.has("quotation.approve");
  const canRead = access.isActive && access.hasStaffRole && (canCreate || canEdit || canApprove || access.permissions.has("quotation.send"));
  const workspaceId = access.workspaceId;
  const search = (params.q ?? "").trim().slice(0, 100).replace(/[,%()_*\\]/g, " ").replace(/\s+/g, " ");
  const status = params.status && statuses.includes(params.status) ? params.status : "all";
  const showArchived = params.archived === "1";
  const page = Math.min(5000, Math.max(1, Number(params.page) || 1));
  let query = supabase.from("quotations").select("id,quotation_number,title,currency_code,subtotal,tax_amount,total_amount,status,vat_rate,tax_inclusive,payment_terms,delivery_terms,place_of_supply,customer_id,archived_at,customers(name)", { count: "exact" });
  if (workspaceId) query = query.eq("workspace_id", workspaceId);
  if (status !== "all") query = query.eq("status", status);
  query = showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (search) query = query.ilike("title", `%${search}%`);
  const [{ data: quotations, error, count }, customerResult] = await Promise.all([
    canRead && workspaceId ? query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE) : Promise.resolve({ data: [], error: null, count: 0 }),
    canCreate || canEdit ? supabase.from("customers").select("id,name").eq("workspace_id", workspaceId ?? "").is("archived_at", null).order("name").limit(300) : Promise.resolve({ data: [], error: null }),
  ]);
  const visible = (quotations ?? []).slice(0, PAGE_SIZE) as QuotationRow[];
  const ids = visible.map((quote) => quote.id);
  const { data: quotationLines } = canRead && ids.length ? await supabase.from("quotation_items").select("id,quotation_id,line_number,item_type,description,quantity,unit_price,line_total,archived_at").in("quotation_id", ids).is("archived_at", null).order("line_number") : { data: [] };
  const lineRows = (quotationLines ?? []) as QuotationLine[];
  const customers = customerResult.data ?? [];
  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales · Commercial</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Quotations</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Prepare priced offers with line items, Ethiopia VAT inputs, payment and delivery terms, and controlled review.</p></div><Badge tone="info">{access.workspace?.currency_code || "ETB"} · Africa/Addis_Ababa</Badge></div>
    {params.error ? <Card role="alert" className="mt-6 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{params.error === "access" ? "Your account does not have permission for this quotation action." : params.error === "validation" ? "Check the title, line items, currency, VAT rate, and customer." : params.error === "status" ? "That status action is no longer available for this quotation." : params.error === "archive" ? "Only draft quotations can be archived or restored." : "The quotation could not be saved. Review the fields and try again."}</Card> : params.saved ? <Card role="status" className="mt-6 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Quotation saved.</Card> : null}
    {!canRead || !workspaceId ? <Card className="mt-7 p-6 text-sm text-[var(--betanor-muted)]">Quotation access is required.</Card> : <><Card className="mt-7 p-4"><form method="get" className="grid gap-3 sm:grid-cols-[1fr_180px_auto_auto] sm:items-end"><div><label htmlFor="quotation-search" className="text-sm font-semibold text-[var(--betanor-navy)]">Search quotations</label><Input id="quotation-search" name="q" defaultValue={search} placeholder="Search by title" className="mt-1"/></div><div><label htmlFor="quotation-status" className="text-sm font-semibold text-[var(--betanor-navy)]">Status</label><select id="quotation-status" name="status" defaultValue={status} className="mt-1 min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="all">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></div><label className="flex min-h-10 items-center gap-2 text-sm"><input name="archived" type="checkbox" value="1" defaultChecked={showArchived}/>Archived only</label><div className="flex gap-2"><Button type="submit">Filter</Button><a href="/workspace/quotations" className="self-center text-sm font-semibold text-[var(--betanor-muted)]">Clear</a></div></form></Card>{error ? <Card role="alert" className="mt-5 border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Quotation records could not be loaded. Verify your role and refresh.</Card> : <QuotationRegister rows={visible} lines={lineRows} customers={customers} canCreate={canCreate} canEdit={canEdit} canApprove={canApprove} page={page} hasPrevious={page > 1} hasNext={(count ?? 0) > page * PAGE_SIZE} search={search} status={status === "all" ? "" : status} showArchived={showArchived}/>}</>}
  </main>;
}
