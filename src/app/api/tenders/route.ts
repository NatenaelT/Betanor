import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tenderStatuses = new Set([
  "DRAFT", "GO_NO_GO", "IN_PROGRESS", "READY_FOR_SUBMISSION", "SUBMITTED",
  "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED",
]);

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function searchTerm(value: unknown) {
  return clean(value).replace(/[,%()_*"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function validDate(value: string, dateOnly = false) {
  if (!value) return true;
  if (dateOnly) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }
  return Number.isFinite(Date.parse(value));
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) {
    return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  }

  const url = new URL(request.url);
  const page = Math.max(1, Math.min(5000, Number(url.searchParams.get("page")) || 1));
  const term = searchTerm(url.searchParams.get("search") ?? url.searchParams.get("q"));
  const requestedStatus = clean(url.searchParams.get("status")).toUpperCase();
  if (requestedStatus && !tenderStatuses.has(requestedStatus)) return NextResponse.json({ error: "Choose a valid tender status." }, { status: 422 });
  const status = tenderStatuses.has(requestedStatus) ? requestedStatus : "";
  let query = supabase
    .from("tenders")
    .select("id,reference_number,title,procuring_organization,status,submission_deadline,estimated_value,currency_code,owner_id,updated_at", { count: "exact" })
    .eq("workspace_id", access.workspaceId)
    .order("submission_deadline", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true });
  if (term) query = query.or(`reference_number.ilike.%${term}%,title.ilike.%${term}%,procuring_organization.ilike.%${term}%`);
  if (status) query = query.eq("status", status);
  const { data, error, count } = await query.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) return NextResponse.json({ error: "Could not load the tender register." }, { status: 400 });
  return NextResponse.json({ tenders: data ?? [], count: count ?? 0, page, pageSize: PAGE_SIZE });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.userId || !access.permissions.has("tender.create")) {
    return NextResponse.json({ error: "Tender creation permission is required." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const title = clean(body.title);
  const referenceNumber = clean(body.referenceNumber) || `BTNR-TND-${new Date().getUTCFullYear()}-${String(Date.now()).slice(-5)}`;
  const organization = clean(body.procuringOrganization);
  const description = clean(body.description);
  const tenderType = clean(body.tenderType);
  const currencyCode = clean(body.currencyCode || "ETB").toUpperCase();
  const issueDate = clean(body.issueDate);
  const submissionDeadline = clean(body.submissionDeadline);
  const rawAmount = clean(body.estimatedValue);
  const departmentId = clean(body.departmentId);

  if (title.length < 3 || title.length > 300) return NextResponse.json({ error: "Tender title must contain 3 to 300 characters." }, { status: 422 });
  if (referenceNumber.length > 120) return NextResponse.json({ error: "Tender reference must be under 120 characters." }, { status: 422 });
  if (organization.length > 240 || description.length > 10000 || tenderType.length > 120) return NextResponse.json({ error: "One of the tender details is too long." }, { status: 422 });
  if (!/^[A-Z]{3}$/.test(currencyCode)) return NextResponse.json({ error: "Currency must be a three-letter code." }, { status: 422 });
  if (!validDate(issueDate, true) || !validDate(submissionDeadline)) return NextResponse.json({ error: "Enter valid tender dates." }, { status: 422 });
  if (rawAmount && !/^\d{1,14}(?:\.\d{1,2})?$/.test(rawAmount)) return NextResponse.json({ error: "Estimated value must be non-negative with up to two decimal places." }, { status: 422 });
  if (departmentId && !uuidPattern.test(departmentId)) return NextResponse.json({ error: "Choose a valid department." }, { status: 422 });

  if (departmentId) {
    const { data: department } = await supabase.from("departments").select("id").eq("id", departmentId).eq("workspace_id", access.workspaceId).maybeSingle();
    if (!department) return NextResponse.json({ error: "Choose a department in this workspace." }, { status: 422 });
  }

  const { data, error } = await supabase.from("tenders").insert({
    workspace_id: access.workspaceId,
    reference_number: referenceNumber,
    title,
    procuring_organization: organization || null,
    description: description || null,
    tender_type: tenderType || null,
    currency_code: currencyCode,
    estimated_value: rawAmount || null,
    issue_date: issueDate || null,
    submission_deadline: submissionDeadline || null,
    owner_id: access.userId,
    created_by: access.userId,
    department_id: departmentId || null,
  }).select("*").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "That tender reference is already used in this workspace." : error.message }, { status: error.code === "23505" ? 409 : 400 });
  return NextResponse.json({ tender: data }, { status: 201 });
}
