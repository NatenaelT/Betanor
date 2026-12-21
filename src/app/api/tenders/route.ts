import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tenderStatuses = new Set([
  "DRAFT", "GO_NO_GO", "IN_PROGRESS", "READY_FOR_SUBMISSION", "SUBMITTED",
  "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED",
]);
const categories = new Set(["Goods", "Works", "Consultancy", "Non-consultancy Services", "IT & Technology", "Other"]);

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

function validOptionalBoolean(value: unknown) {
  if (value === "" || value === null || value === undefined) return null;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return undefined;
}

function makeReference() {
  return `BTNR-TND-${new Date().getUTCFullYear()}-${String(randomInt(0, 100000)).padStart(5, "0")}`;
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) {
    return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  }

  const url = new URL(request.url);
  const page = Math.max(1, Math.min(5000, Number(url.searchParams.get("page")) || 1));
  const allowedPageSizes = new Set([10, 25, 50, 100]);
  const requestedPageSize = Number(url.searchParams.get("pageSize"));
  const pageSize = allowedPageSizes.has(requestedPageSize) ? requestedPageSize : 25;
  const term = searchTerm(url.searchParams.get("search") ?? url.searchParams.get("q"));
  const requestedStatus = clean(url.searchParams.get("status")).toUpperCase();
  const status = requestedStatus === "ALL" ? "" : requestedStatus;
  if (status && !tenderStatuses.has(status)) return NextResponse.json({ error: "Choose a valid tender status." }, { status: 422 });
  const allowedSorts: Record<string, string> = {
    deadline: "submission_deadline", title: "title", organization: "procuring_organization",
    score: "ai_compatibility_score", created: "created_at",
  };
  const sort = url.searchParams.get("sort") || "deadline";
  const column = allowedSorts[sort] || allowedSorts.deadline;
  const ascending = url.searchParams.get("direction") === "asc";
  const category = clean(url.searchParams.get("category"));
  const source = clean(url.searchParams.get("source")).toUpperCase();
  const view = clean(url.searchParams.get("view")).toLowerCase();

  let query = supabase.from("tenders")
    .select("id,reference_number,title,procuring_organization,status,decision_status,decision_reason,decision_by,decision_at,archived_at,archived_by,archive_reason,archived_previous_status,submission_deadline,estimated_value,currency_code,owner_id,updated_at,source_type,source_name,category,ai_compatibility_score", { count: "exact" })
    .eq("workspace_id", access.workspaceId)
    .order(column, { ascending, nullsFirst: false })
    .order("id", { ascending: true });
  if (view === "drafts") query = query.in("status", ["DRAFT", "GO_NO_GO"]).is("archived_at", null);
  else if (view === "management") query = query.not("status", "in", '("DRAFT","GO_NO_GO","SUBMITTED","UNDER_EVALUATION","AWARDED","LOST","CANCELLED")').is("archived_at", null);
  else if (view === "submitted") query = query.in("status", ["SUBMITTED", "UNDER_EVALUATION", "AWARDED", "LOST"]).is("archived_at", null);
  else if (view === "archived") query = query.not("archived_at", "is", null);
  else query = query.is("archived_at", null);
  if (term) query = query.or(`reference_number.ilike.%${term}%,title.ilike.%${term}%,procuring_organization.ilike.%${term}%`);
  if (status) query = query.eq("status", status);
  if (category && category.length <= 100) query = query.eq("category", category);
  if (source === "MANUAL" || source === "CRAWLED") query = query.eq("source_type", source);
  const { data, error, count } = await query.range((page - 1) * pageSize, page * pageSize - 1);
  if (error) return NextResponse.json({ error: "Could not load the tender register." }, { status: 400 });
  return NextResponse.json({ tenders: data ?? [], count: count ?? 0, page, pageSize });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.userId || !access.permissions.has("tender.create")) {
    return NextResponse.json({ error: "Tender creation permission is required." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const title = clean(body.title);
  const referenceNumber = clean(body.reference_number) || makeReference();
  const organization = clean(body.procuring_organization);
  const description = clean(body.description);
  const tenderType = clean(body.tender_type);
  const category = clean(body.category || "Other");
  const sourceType = clean(body.source_type || "MANUAL").toUpperCase();
  const sourceName = clean(body.source_name);
  const sourceUrl = clean(body.source_url);
  const sourceRecordId = clean(body.source_record_id);
  const procurementMethod = clean(body.procurement_method);
  const procurementRegion = clean(body.procurement_region);
  const contractDuration = clean(body.contract_duration);
  const eligibilityRequirements = clean(body.eligibility_requirements);
  const currencyCode = clean(body.currency_code || "ETB").toUpperCase();
  const issueDate = clean(body.issue_date);
  const submissionDeadline = clean(body.submission_deadline);
  const clarificationDeadline = clean(body.clarification_deadline);
  const preBidMeetingAt = clean(body.pre_bid_meeting_at);
  const openingDate = clean(body.opening_date);
  const estimatedValue = clean(body.estimated_value);
  const bidSecurityAmount = clean(body.bid_security_amount);
  const bidValidityDays = clean(body.bid_validity_days);
  const submissionCopies = clean(body.submission_copies);
  const paymentTerms = clean(body.payment_terms);
  const submissionMethod = clean(body.submission_method);
  const submissionLocation = clean(body.submission_location);
  const submissionContact = clean(body.submission_contact);
  const departmentId = clean(body.department_id);
  const status = clean(body.status || "DRAFT").toUpperCase();
  const bidSecurityRequired = validOptionalBoolean(body.bid_security_required);
  const performanceSecurityRequired = validOptionalBoolean(body.performance_security_required);
  const sourceData = body.source_data ?? {};

  if (title.length < 3 || title.length > 300) return NextResponse.json({ error: "Tender title must contain 3 to 300 characters." }, { status: 422 });
  if (referenceNumber.length > 120) return NextResponse.json({ error: "Tender reference must be under 120 characters." }, { status: 422 });
  if (organization.length > 240 || description.length > 10000 || tenderType.length > 120 || category.length > 100 || sourceName.length > 160 || sourceUrl.length > 1000 || sourceRecordId.length > 200 || procurementMethod.length > 160 || procurementRegion.length > 200 || contractDuration.length > 160 || eligibilityRequirements.length > 10000 || paymentTerms.length > 2000 || submissionMethod.length > 160 || submissionLocation.length > 500 || submissionContact.length > 240) {
    return NextResponse.json({ error: "One of the tender details is too long." }, { status: 422 });
  }
  if (!categories.has(category)) return NextResponse.json({ error: "Choose a valid tender category." }, { status: 422 });
  if (sourceType !== "MANUAL" && sourceType !== "CRAWLED") return NextResponse.json({ error: "Choose Manual or Crawler import as the source." }, { status: 422 });
  if (status !== "DRAFT" && status !== "GO_NO_GO") return NextResponse.json({ error: "Register the tender as a draft or send it to the existing Go/No-Go workflow." }, { status: 422 });
  if (bidSecurityRequired === undefined || performanceSecurityRequired === undefined) return NextResponse.json({ error: "Financial requirement answers must be Yes, No, or Not specified." }, { status: 422 });
  if (!/^[A-Z]{3}$/.test(currencyCode)) return NextResponse.json({ error: "Currency must be a three-letter code." }, { status: 422 });
  if (!validDate(issueDate, true) || !validDate(submissionDeadline) || !validDate(clarificationDeadline) || !validDate(preBidMeetingAt) || !validDate(openingDate)) return NextResponse.json({ error: "Enter valid tender dates." }, { status: 422 });
  if (estimatedValue && !/^\d{1,14}(?:\.\d{1,2})?$/.test(estimatedValue)) return NextResponse.json({ error: "Estimated value must be non-negative with up to two decimal places." }, { status: 422 });
  if (bidSecurityAmount && !/^\d{1,14}(?:\.\d{1,2})?$/.test(bidSecurityAmount)) return NextResponse.json({ error: "Bid security amount must be non-negative with up to two decimal places." }, { status: 422 });
  if (bidValidityDays && (!/^\d+$/.test(bidValidityDays) || Number(bidValidityDays) < 1 || Number(bidValidityDays) > 100000)) return NextResponse.json({ error: "Bid validity must be a positive whole number of days." }, { status: 422 });
  if (submissionCopies && (!/^\d+$/.test(submissionCopies) || Number(submissionCopies) < 1 || Number(submissionCopies) > 100000)) return NextResponse.json({ error: "Submission copies must be a positive whole number." }, { status: 422 });
  if (sourceUrl) {
    try {
      const parsed = new URL(sourceUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("Invalid protocol");
    } catch {
      return NextResponse.json({ error: "Source URL must begin with https:// or http://." }, { status: 422 });
    }
  }
  if (!sourceData || typeof sourceData !== "object" || Array.isArray(sourceData) || JSON.stringify(sourceData).length > 65_000) return NextResponse.json({ error: "Crawler source data must be a JSON object under 65 KB." }, { status: 422 });
  if (departmentId && !uuidPattern.test(departmentId)) return NextResponse.json({ error: "Choose a valid department." }, { status: 422 });

  if (departmentId) {
    const { data: department } = await supabase.from("departments").select("id").eq("id", departmentId).eq("workspace_id", access.workspaceId).maybeSingle();
    if (!department) return NextResponse.json({ error: "Choose a department in this workspace." }, { status: 422 });
  }

  if (sourceType === "CRAWLED" && sourceRecordId) {
    const { data: duplicate } = await supabase.from("tenders").select("id")
      .eq("workspace_id", access.workspaceId).eq("source_type", "CRAWLED").eq("source_record_id", sourceRecordId).maybeSingle();
    if (duplicate) return NextResponse.json({ error: "This crawler record is already registered.", existingTenderId: duplicate.id }, { status: 409 });
  }
  if (submissionDeadline) {
    let duplicateQuery = supabase.from("tenders").select("id")
      .eq("workspace_id", access.workspaceId).eq("title", title).eq("submission_deadline", submissionDeadline);
    duplicateQuery = organization ? duplicateQuery.eq("procuring_organization", organization) : duplicateQuery.is("procuring_organization", null);
    const { data: duplicate } = await duplicateQuery.maybeSingle();
    if (duplicate) return NextResponse.json({ error: "A tender with the same title, organization, and deadline is already registered.", existingTenderId: duplicate.id }, { status: 409 });
  }

  const { data, error } = await supabase.from("tenders").insert({
    workspace_id: access.workspaceId,
    reference_number: referenceNumber,
    title,
    procuring_organization: organization || null,
    description: description || null,
    tender_type: tenderType || null,
    category,
    source_type: sourceType,
    source_name: sourceName || null,
    source_url: sourceUrl || null,
    source_record_id: sourceRecordId || null,
    source_data: sourceData,
    procurement_method: procurementMethod || null,
    procurement_region: procurementRegion || null,
    contract_duration: contractDuration || null,
    eligibility_requirements: eligibilityRequirements || null,
    currency_code: currencyCode,
    estimated_value: estimatedValue || null,
    issue_date: issueDate || null,
    submission_deadline: submissionDeadline || null,
    clarification_deadline: clarificationDeadline || null,
    pre_bid_meeting_at: preBidMeetingAt || null,
    opening_date: openingDate || null,
    bid_security_required: bidSecurityRequired,
    bid_security_amount: bidSecurityAmount || null,
    performance_security_required: performanceSecurityRequired,
    bid_validity_days: bidValidityDays || null,
    payment_terms: paymentTerms || null,
    submission_method: submissionMethod || null,
    submission_location: submissionLocation || null,
    submission_contact: submissionContact || null,
    submission_copies: submissionCopies || null,
    status,
    owner_id: access.userId,
    created_by: access.userId,
    department_id: departmentId || null,
  }).select("*").single();

  if (error) return NextResponse.json({ error: error.code === "23505" ? "That tender reference or crawler source record is already registered in this workspace." : "Tender registration failed. Please review the details and retry." }, { status: error.code === "23505" ? 409 : 400 });
  return NextResponse.json({ tender: data }, { status: 201 });
}
