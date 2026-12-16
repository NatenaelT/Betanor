import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const tenderStatuses = new Set([
  "DRAFT",
  "GO_NO_GO",
  "IN_PROGRESS",
  "READY_FOR_SUBMISSION",
  "SUBMITTED",
  "UNDER_EVALUATION",
  "AWARDED",
  "LOST",
  "CANCELLED",
]);
const tenderCategories = new Set(["Goods", "Works", "Consultancy", "Non-consultancy Services", "IT & Technology", "Other"]);

type PatchBody = Record<string, unknown>;

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function validDate(value: string, dateOnly = false) {
  if (!value) return true;
  if (dateOnly && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) {
    return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  }

  const { data: tender, error } = await supabase.from("tenders").select("*")
    .eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (error) return NextResponse.json({ error: "Tender details could not be loaded." }, { status: 400 });
  if (!tender) return NextResponse.json({ error: "Tender not found or not available to your role." }, { status: 404 });

  const [{ data: requirements, error: requirementsError }, { data: decisionHistory }] = await Promise.all([
    supabase.from("tender_requirements")
      .select("id,title,description,category,is_mandatory,is_complete,attachment_path,attachment_file_name,attachment_mime_type,attachment_size_bytes")
      .eq("tender_id", id).order("sort_order"),
    supabase.from("tender_decision_history")
      .select("id,action,reason,previous_status,new_status,previous_archive_state,new_archive_state,actor_name,acted_at")
      .eq("tender_id", id).order("acted_at", { ascending: false }),
  ]);
  if (requirementsError) return NextResponse.json({ error: "Tender attachments could not be loaded." }, { status: 400 });
  return NextResponse.json({ tender, requirements: requirements ?? [], decisionHistory: decisionHistory ?? [] });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.edit")) {
    return NextResponse.json({ error: "Tender edit permission is required." }, { status: 403 });
  }

  const { data: existingTender, error: existingTenderError } = await supabase.from("tenders")
    .select("id,archived_at")
    .eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (existingTenderError) return NextResponse.json({ error: "Tender details could not be checked safely." }, { status: 400 });
  if (!existingTender) return NextResponse.json({ error: "Tender not found or not available to your role." }, { status: 404 });
  if (existingTender.archived_at) return NextResponse.json({ error: "Restore this archived tender before editing it." }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as PatchBody;
  const patch: Record<string, unknown> = {};
  const optionalTextFields = [
    "procuring_organization", "description", "tender_type", "source_name", "source_url",
    "source_record_id", "procurement_method", "procurement_region", "contract_duration",
    "eligibility_requirements", "payment_terms", "submission_method", "submission_location", "submission_contact",
  ] as const;

  if ("reference_number" in body) {
    const referenceNumber = clean(body.reference_number);
    if (!referenceNumber || referenceNumber.length > 120) {
      return NextResponse.json({ error: "Enter a valid tender reference number." }, { status: 422 });
    }
    patch.reference_number = referenceNumber;
  }

  if ("title" in body) {
    const title = clean(body.title);
    if (title.length < 3 || title.length > 300) {
      return NextResponse.json({ error: "Tender title must contain 3 to 300 characters." }, { status: 422 });
    }
    patch.title = title;
  }

  for (const key of optionalTextFields) {
    if (key in body) {
      const value = clean(body[key]);
      const maxLength = key === "description" || key === "eligibility_requirements" ? 10_000
        : key === "payment_terms" ? 2_000
          : key === "submission_location" ? 500
            : key === "submission_contact" ? 240
              : key === "procuring_organization" ? 240
                : key === "source_name" ? 160
                  : key === "source_url" ? 1_000
                    : key === "source_record_id" ? 200
                      : 160;
      if (value.length > maxLength) return NextResponse.json({ error: "One of the tender details is too long." }, { status: 422 });
      patch[key] = value || null;
    }
  }

  if ("source_type" in body) {
    const sourceType = clean(body.source_type).toUpperCase();
    if (!new Set(["MANUAL", "CRAWLED"]).has(sourceType)) return NextResponse.json({ error: "Choose Manual or Crawler import as the source." }, { status: 422 });
    patch.source_type = sourceType;
  }

  if ("category" in body) {
    const category = clean(body.category);
    if (!tenderCategories.has(category)) return NextResponse.json({ error: "Choose a valid tender category." }, { status: 422 });
    patch.category = category;
  }

  if ("source_url" in patch && patch.source_url) {
    try {
      const parsed = new URL(String(patch.source_url));
      if (!(parsed.protocol === "http:" || parsed.protocol === "https:")) throw new Error("Invalid protocol");
    } catch {
      return NextResponse.json({ error: "Source URL must begin with https:// or http://." }, { status: 422 });
    }
  }

  if ("source_data" in body) {
    const sourceData = body.source_data;
    if (!sourceData || typeof sourceData !== "object" || Array.isArray(sourceData) || JSON.stringify(sourceData).length > 65_000) {
      return NextResponse.json({ error: "Crawler source data must be a JSON object under 65 KB." }, { status: 422 });
    }
    patch.source_data = sourceData;
  }

  if ("status" in body) {
    const status = clean(body.status).toUpperCase();
    if (!tenderStatuses.has(status) || status === "SUBMITTED") {
      return NextResponse.json({ error: "Choose a valid tender status." }, { status: 422 });
    }
    patch.status = status;
  }

  if ("currency_code" in body) {
    const currencyCode = clean(body.currency_code).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currencyCode)) {
      return NextResponse.json({ error: "Currency must be a three-letter code." }, { status: 422 });
    }
    patch.currency_code = currencyCode;
  }

  for (const [key, dateOnly] of [
    ["issue_date", true], ["submission_deadline", false], ["clarification_deadline", false],
    ["pre_bid_meeting_at", false], ["opening_date", false],
  ] as const) {
    if (key in body) {
      const value = clean(body[key]);
      if (!validDate(value, dateOnly)) {
        return NextResponse.json({ error: "Enter valid tender dates." }, { status: 422 });
      }
      patch[key] = value || null;
    }
  }

  for (const key of ["bid_security_required", "performance_security_required"] as const) {
    if (key in body) {
      const value = body[key];
      if (value === "" || value === null || value === undefined) patch[key] = null;
      else if (value === true || value === "true") patch[key] = true;
      else if (value === false || value === "false") patch[key] = false;
      else return NextResponse.json({ error: "Financial requirement answers must be Yes, No, or Not specified." }, { status: 422 });
    }
  }

  for (const [key, max] of [["estimated_value", 999_999_999_999_99], ["bid_security_amount", 999_999_999_999_99]] as const) {
    if (key in body) {
      const value = clean(body[key]);
      if (!value) patch[key] = null;
      else {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount < 0 || amount > max) return NextResponse.json({ error: "Financial amounts must be non-negative and within the supported range." }, { status: 422 });
        patch[key] = amount;
      }
    }
  }

  for (const key of ["bid_validity_days", "submission_copies"] as const) {
    if (key in body) {
      const value = clean(body[key]);
      if (!value) patch[key] = null;
      else {
        const number = Number(value);
        if (!Number.isInteger(number) || number < 1 || number > 100_000) return NextResponse.json({ error: "Enter a valid positive whole number." }, { status: 422 });
        patch[key] = number;
      }
    }
  }

  if ("department_id" in body) {
    const departmentId = clean(body.department_id);
    if (departmentId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(departmentId)) {
      return NextResponse.json({ error: "Choose a valid department." }, { status: 422 });
    }
    patch.department_id = departmentId || null;
  }

  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: "No tender changes were provided." }, { status: 422 });
  }

  const { data, error } = await supabase
    .from("tenders")
    .update(patch)
    .eq("id", id)
    .eq("workspace_id", access.workspaceId)
    .select("*")
    .maybeSingle();

  if (error) {
    const status = error.code === "23505" ? 409 : error.message.toLowerCase().includes("immutable") ? 409 : 400;
    return NextResponse.json({ error: status === 409 ? "The reference or crawler record is already registered, or this submitted tender is locked." : error.message }, { status });
  }
  if (!data) return NextResponse.json({ error: "Tender not found or not available to your role." }, { status: 404 });
  return NextResponse.json({ tender: data });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.delete")) {
    return NextResponse.json({ error: "Tender delete permission is required." }, { status: 403 });
  }

  const { data: tender } = await supabase
    .from("tenders")
    .select("id,status,archived_at")
    .eq("id", id)
    .eq("workspace_id", access.workspaceId)
    .maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found or not available to your role." }, { status: 404 });
  if (tender.status !== "DRAFT" || tender.archived_at) return NextResponse.json({ error: "Only undecided active draft tenders can be permanently deleted. Archive other tenders to preserve their history." }, { status: 409 });

  const { data: attachments, error: attachmentQueryError } = await supabase
    .from("tender_requirements")
    .select("attachment_path")
    .eq("tender_id", id)
    .not("attachment_path", "is", null);
  if (attachmentQueryError) return NextResponse.json({ error: "Tender attachments could not be checked safely. Try again." }, { status: 400 });
  if ((attachments ?? []).some((row) => Boolean(row.attachment_path))) {
    return NextResponse.json({ error: "Remove the attached files from the tender checklist before deleting this tender." }, { status: 409 });
  }

  const { error, count } = await supabase
    .from("tenders")
    .delete({ count: "exact" })
    .eq("id", id)
    .eq("workspace_id", access.workspaceId);

  if (error) {
    const submittedLock = error.message.toLowerCase().includes("immutable") || error.message.toLowerCase().includes("only undecided active draft tenders");
    const blockedByRelatedRecord = error.code === "23503";
    const message = submittedLock
      ? "Only undecided active draft tenders can be permanently deleted. Archive other tenders to preserve their history."
      : blockedByRelatedRecord
        ? "This tender still has related records that must be resolved before deletion."
        : "Tender deletion failed. Please try again or contact an administrator.";
    return NextResponse.json(
      { error: message },
      { status: submittedLock || blockedByRelatedRecord ? 409 : 400 },
    );
  }
  if (!count) return NextResponse.json({ error: "Tender not found or not available to your role." }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
