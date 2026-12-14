import Link from "next/link";
import { redirect } from "next/navigation";

import { TenderManagementPanel } from "@/components/tenders/tender-management-panel";
import { Badge } from "@/components/ui/badge";
import { PageControls } from "@/components/ui/page-controls";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 24;
const tenderStatuses = [
  "DRAFT",
  "GO_NO_GO",
  "IN_PROGRESS",
  "READY_FOR_SUBMISSION",
  "SUBMITTED",
  "UNDER_EVALUATION",
  "AWARDED",
  "LOST",
  "CANCELLED",
] as const;

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default async function TendersPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const page = Math.max(1, Math.min(5000, Number(single(params.page)) || 1));
  const search = single(params.q).replace(/[,%()_*"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const requestedStatus = single(params.status).toUpperCase();
  const status = tenderStatuses.includes(requestedStatus as (typeof tenderStatuses)[number]) ? requestedStatus : "all";
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) redirect("/workspace");

  let registerQuery = supabase
    .from("tenders")
    .select("id,reference_number,title,procuring_organization,status,submission_deadline,estimated_value,currency_code", { count: "exact" })
    .eq("workspace_id", access.workspaceId)
    .order("submission_deadline", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true });
  if (search) registerQuery = registerQuery.or(`reference_number.ilike.%${search}%,title.ilike.%${search}%,procuring_organization.ilike.%${search}%`);
  if (status !== "all") registerQuery = registerQuery.eq("status", status);

  const [register, openCount, deadlineCount, submittedCount] = await Promise.all([
    registerQuery.range((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).not("status", "in", "(\"SUBMITTED\",\"AWARDED\",\"LOST\",\"CANCELLED\")"),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).not("submission_deadline", "is", null),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).in("status", ["SUBMITTED", "AWARDED"]),
  ]);

  const lastPage = Math.max(1, Math.ceil((register.count ?? 0) / PAGE_SIZE));
  if (page > lastPage) {
    const redirectQuery = new URLSearchParams();
    redirectQuery.set("page", String(lastPage));
    if (search) redirectQuery.set("q", search);
    if (status !== "all") redirectQuery.set("status", status);
    redirect(`/workspace/tenders?${redirectQuery.toString()}`);
  }

  const tenders = register.data ?? [];
  const totalCount = register.count ?? 0;
  const hasNextPage = tenders.length > PAGE_SIZE;
  const query = new URLSearchParams();
  if (search) query.set("q", search);
  if (status !== "all") query.set("status", status);
  const filterSuffix = query.size ? `&${query.toString()}` : "";

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8 lg:py-10">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales & delivery · Tenders</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Tender management</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Coordinate go/no-go decisions, technical and financial proposal work, CPO and bank guarantees, submission letters, and immutable final submissions.</p></div>
      <div className="flex flex-wrap items-center gap-3"><Link href="/workspace/tenders/company" className="text-sm font-semibold text-blue-700">Company intelligence</Link><Badge tone="info">Role-aware tender desk</Badge></div>
    </div>
    <TenderManagementPanel
      tenders={tenders.slice(0, PAGE_SIZE) as never[]}
      canCreate={access.permissions.has("tender.create")}
      canEdit={access.permissions.has("tender.edit")}
      canDelete={access.permissions.has("tender.delete")}
      query={search}
      statusFilter={status}
      page={page}
      totalCount={totalCount}
      summaryCounts={{ open: openCount.count ?? 0, deadlines: deadlineCount.count ?? 0, submitted: submittedCount.count ?? 0 }}
    />
    <PageControls page={page} hasPrevious={page > 1} hasNext={hasNextPage} hrefForPage={(next) => `/workspace/tenders?page=${next}${filterSuffix}`} />
  </main>;
}
