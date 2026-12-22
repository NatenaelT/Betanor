import Link from "next/link";
import { redirect } from "next/navigation";

import { TenderManagementPanel } from "@/components/tenders/tender-management-panel";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/server";
import { tenderCategories, tenderStatuses } from "@/lib/tender-registration";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const pageSizes = new Set([10, 25, 50, 100]);
const tenderViews = new Set(["drafts", "active", "submitted", "awarded", "unsuccessful", "archived"]);
const sortColumns: Record<string, string> = {
  deadline: "submission_deadline",
  title: "title",
  organization: "procuring_organization",
  score: "ai_compatibility_score",
  created: "created_at",
};

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default async function TendersPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, supabase] = await Promise.all([searchParams, createClient()]);
  const requestedPage = Math.max(1, Math.min(5000, Number(single(params.page)) || 1));
  const requestedSize = Number(single(params.size));
  const pageSize = pageSizes.has(requestedSize) ? requestedSize : 25;
  const search = single(params.q).replace(/[,%()_*"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const requestedStatus = single(params.status).toUpperCase();
  const status = tenderStatuses.some(([value]) => value === requestedStatus) ? requestedStatus : "all";
  const requestedCategory = single(params.category);
  const category = (tenderCategories as readonly string[]).includes(requestedCategory) ? requestedCategory : "all";
  const source = ["MANUAL", "CRAWLED"].includes(single(params.source).toUpperCase()) ? single(params.source).toUpperCase() : "all";
  const view = tenderViews.has(single(params.view)) ? single(params.view) : "drafts";
  const sort = Object.hasOwn(sortColumns, single(params.sort)) ? single(params.sort) : "created";
  const direction = single(params.direction) === "asc" ? "asc" : "desc";
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) redirect("/workspace");

  let registerQuery = supabase.from("tenders")
    .select("id,reference_number,title,procuring_organization,status,decision_status,decision_reason,decision_by,decision_at,archived_at,archived_by,archive_reason,archived_previous_status,submission_deadline,estimated_value,currency_code,source_type,source_name,category,ai_compatibility_score,created_at,updated_at", { count: "exact" })
    .eq("workspace_id", access.workspaceId)
    .order(sortColumns[sort], { ascending: direction === "asc", nullsFirst: false })
    .order("id", { ascending: true });
  if (view === "drafts") registerQuery = registerQuery.in("status", ["DRAFT", "GO_NO_GO"]).is("archived_at", null);
  else if (view === "active") registerQuery = registerQuery.in("status", ["IN_PROGRESS", "READY_FOR_SUBMISSION"]).is("archived_at", null);
  else if (view === "submitted") registerQuery = registerQuery.in("status", ["SUBMITTED", "UNDER_EVALUATION"]).is("archived_at", null);
  else if (view === "awarded") registerQuery = registerQuery.eq("status", "AWARDED").is("archived_at", null);
  else if (view === "unsuccessful") registerQuery = registerQuery.in("status", ["LOST", "CANCELLED"]).is("archived_at", null);
  else if (view === "archived") registerQuery = registerQuery.not("archived_at", "is", null);
  else registerQuery = registerQuery.is("archived_at", null);
  if (search) registerQuery = registerQuery.or(`reference_number.ilike.%${search}%,title.ilike.%${search}%,procuring_organization.ilike.%${search}%`);
  if (status !== "all") registerQuery = registerQuery.eq("status", status);
  if (category !== "all") registerQuery = registerQuery.eq("category", category);
  if (source !== "all") registerQuery = registerQuery.eq("source_type", source);

  const [register, openCount, deadlineCount, submittedCount, departmentsResult] = await Promise.all([
    registerQuery.range((requestedPage - 1) * pageSize, requestedPage * pageSize - 1),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).is("archived_at", null).not("status", "in", '("SUBMITTED","UNDER_EVALUATION","AWARDED","LOST","CANCELLED")'),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).is("archived_at", null).gt("submission_deadline", new Date().toISOString()),
    supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).is("archived_at", null).in("status", ["SUBMITTED", "UNDER_EVALUATION", "AWARDED", "LOST"]),
    access.permissions.has("tender.create") || access.permissions.has("tender.edit")
      ? supabase.from("departments").select("id,name").eq("workspace_id", access.workspaceId).eq("status", "active").order("name")
      : Promise.resolve({ data: [] }),
  ]);

  const totalCount = register.count ?? 0;
  const pageTenderIds = (register.data ?? []).map((tender) => tender.id);
  const { data: pageRequirements } = pageTenderIds.length
    ? await supabase.from("tender_requirements").select("tender_id,is_complete").in("tender_id", pageTenderIds)
    : { data: [] as Array<{ tender_id: string; is_complete: boolean }> };
  const requirementTotals = new Map<string, { count: number; complete: number }>();
  for (const requirement of pageRequirements ?? []) {
    const current = requirementTotals.get(requirement.tender_id) ?? { count: 0, complete: 0 };
    current.count += 1;
    if (requirement.is_complete) current.complete += 1;
    requirementTotals.set(requirement.tender_id, current);
  }
  const tenders = (register.data ?? []).map((tender) => {
    const progress = requirementTotals.get(tender.id);
    return { ...tender, preparation_progress: progress?.count ? Math.round(progress.complete / progress.count * 100) : 0 };
  });
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  if (requestedPage > pageCount) {
    const redirectQuery = new URLSearchParams();
    redirectQuery.set("page", String(pageCount));
    redirectQuery.set("size", String(pageSize));
    if (search) redirectQuery.set("q", search);
    if (status !== "all") redirectQuery.set("status", status);
    if (category !== "all") redirectQuery.set("category", category);
    if (source !== "all") redirectQuery.set("source", source);
    if (view !== "all") redirectQuery.set("view", view);
    redirectQuery.set("sort", sort);
    redirectQuery.set("direction", direction);
    redirect(`/workspace/tenders?${redirectQuery.toString()}`);
  }

  return <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-9">
    <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Sales & delivery · Tenders</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Tender management</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--betanor-muted)]">Review registered opportunities, complete procurement information, and continue through the existing Go/No-Go and submission workflow.</p></div>
      <div className="flex flex-wrap items-center gap-3"><Link href="/workspace/tenders/company" className="text-sm font-semibold text-blue-700">Company intelligence</Link><Badge tone="info">Role-aware tender desk</Badge></div>
    </div>
    <TenderManagementPanel
      tenders={tenders as never[]}
      departments={departmentsResult.data ?? []}
      canCreate={access.permissions.has("tender.create")}
      canEdit={access.permissions.has("tender.edit")}
      canDelete={access.permissions.has("tender.delete")}
      canDecide={access.permissions.has("tender.decide")}
      canArchive={access.permissions.has("tender.archive")}
      canRestore={access.permissions.has("tender.restore")}
      viewFilter={view}
      query={search}
      statusFilter={status}
      categoryFilter={category}
      sourceFilter={source}
      sort={sort}
      direction={direction}
      page={requestedPage}
      pageSize={pageSize}
      pageCount={pageCount}
      totalCount={totalCount}
      summaryCounts={{ open: openCount.count ?? 0, deadlines: deadlineCount.count ?? 0, submitted: submittedCount.count ?? 0 }}
      loadError={Boolean(register.error)}
    />
  </main>;
}
