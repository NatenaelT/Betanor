import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const categories = new Set([
  "Technical",
  "Financial",
  "Licences & Registrations",
  "Legal",
  "Administrative",
  "Security & Guarantees",
  "Submission",
  "Other",
]);

async function getContext(tenderId: string, permission = "tender.edit") {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.userId || !access.permissions.has(permission)) {
    return { error: NextResponse.json({ error: permission === "tender.offer_review" ? "Tender checklist review permission is required." : "Tender edit permission is required." }, { status: 403 }) };
  }
  const { data: tender, error } = await supabase
    .from("tenders")
    .select("id,status,workspace_id,archived_at")
    .eq("id", tenderId)
    .eq("workspace_id", access.workspaceId)
    .maybeSingle();
  if (error || !tender) return { error: NextResponse.json({ error: "Tender not found." }, { status: 404 }) };
  if (tender.status === "SUBMITTED" || tender.archived_at) {
    return { error: NextResponse.json({ error: "A submitted tender checklist is locked." }, { status: 409 }) };
  }
  return { supabase, access, tender };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext(id);
  if (context.error) return context.error;
  const body = await request.json().catch(() => ({}));
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category = typeof body.category === "string" && categories.has(body.category) ? body.category : "Other";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : null;
  const assigneeId = typeof body.assigneeId === "string" ? body.assigneeId : "";
  const dueAt = typeof body.dueAt === "string" ? body.dueAt.trim() : "";
  if (!title || title.length > 240) return NextResponse.json({ error: "Enter a checklist title (maximum 240 characters)." }, { status: 422 });
  if (dueAt && !Number.isFinite(Date.parse(dueAt))) return NextResponse.json({ error: "Choose a valid checklist deadline." }, { status: 422 });
  if (assigneeId) {
    const { data: assignee } = await context.supabase!.from("profiles").select("id").eq("id", assigneeId).eq("workspace_id", context.access!.workspaceId).eq("account_type", "staff").eq("is_active", true).maybeSingle();
    if (!assignee) return NextResponse.json({ error: "Choose an active staff member in this workspace." }, { status: 422 });
  }

  const { data, error } = await context.supabase!.from("tender_requirements").insert({
    tender_id: id,
    title,
    description: description || null,
    category,
    is_mandatory: body.isMandatory === true,
    assignee_id: assigneeId || null,
    due_at: dueAt ? new Date(dueAt).toISOString() : null,
  }).select("*").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ requirement: data }, { status: 201 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const reviewAction = body.reviewAction === "request" || body.reviewAction === "approve" || body.reviewAction === "changes" ? body.reviewAction : null;
  const context = await getContext(id, reviewAction === "approve" || reviewAction === "changes" ? "tender.offer_review" : "tender.edit");
  if (context.error) return context.error;
  const requirementId = typeof body.id === "string" ? body.id : "";
  if (!requirementId) return NextResponse.json({ error: "Checklist item is required." }, { status: 422 });

  const update: Record<string, unknown> = {};
  if (reviewAction) {
    if (reviewAction === "request") update.review_status = "PENDING";
    else {
      update.review_status = reviewAction === "approve" ? "APPROVED" : "CHANGES_REQUESTED";
      update.reviewed_by = context.access!.userId;
      const note = typeof body.reviewNote === "string" ? body.reviewNote.trim().slice(0, 2000) : "";
      if (reviewAction === "changes" && note.length < 3) return NextResponse.json({ error: "Add a clear note describing the required changes." }, { status: 422 });
      update.review_note = note || null;
    }
  }
  if (typeof body.isComplete === "boolean") {
    update.is_complete = body.isComplete;
    update.completed_by = body.isComplete ? context.access!.userId : null;
    update.completed_at = body.isComplete ? new Date().toISOString() : null;
  }
  if (typeof body.title === "string") {
    const title = body.title.trim();
    if (!title || title.length > 240) return NextResponse.json({ error: "Enter a checklist title (maximum 240 characters)." }, { status: 422 });
    update.title = title;
  }
  if (typeof body.category === "string") {
    if (!categories.has(body.category)) return NextResponse.json({ error: "Choose a valid checklist category." }, { status: 422 });
    update.category = body.category;
  }
  if (typeof body.description === "string" || body.description === null) {
    update.description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) || null : null;
  }
  if (typeof body.isMandatory === "boolean") update.is_mandatory = body.isMandatory;
  if (typeof body.assigneeId === "string") {
    const assigneeId = body.assigneeId.trim();
    if (assigneeId) {
      const { data: assignee } = await context.supabase!.from("profiles").select("id").eq("id", assigneeId).eq("workspace_id", context.access!.workspaceId).eq("account_type", "staff").eq("is_active", true).maybeSingle();
      if (!assignee) return NextResponse.json({ error: "Choose an active staff member in this workspace." }, { status: 422 });
    }
    update.assignee_id = assigneeId || null;
  }
  if (typeof body.dueAt === "string") {
    const dueAt = body.dueAt.trim();
    if (dueAt && !Number.isFinite(Date.parse(dueAt))) return NextResponse.json({ error: "Choose a valid checklist deadline." }, { status: 422 });
    update.due_at = dueAt ? new Date(dueAt).toISOString() : null;
  }
  if (!Object.keys(update).length) return NextResponse.json({ error: "No checklist changes were provided." }, { status: 422 });

  const { data, error } = await context.supabase!.from("tender_requirements")
    .update(update)
    .eq("id", requirementId)
    .eq("tender_id", id)
    .select("*")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "55000" ? 409 : 400 });
  if (!data) return NextResponse.json({ error: "Checklist item not found." }, { status: 404 });
  if (reviewAction) {
    const actionLabel = reviewAction === "request" ? "submitted for review" : reviewAction === "approve" ? "approved" : "returned with requested changes";
    await context.supabase!.from("tender_activities").insert({
      tender_id: id,
      activity_type: `REQUIREMENT_${reviewAction === "request" ? "REVIEW_REQUESTED" : reviewAction === "approve" ? "APPROVED" : "CHANGES_REQUESTED"}`,
      body: `Checklist item “${data.title}” ${actionLabel}.${data.review_note ? ` ${data.review_note}` : ""}`,
      actor_id: context.access!.userId,
      metadata: { requirement_id: data.id, review_status: data.review_status },
    });
  }
  return NextResponse.json({ requirement: data });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext(id);
  if (context.error) return context.error;

  const { data: requirement, error: readError } = await context.supabase!.from("tender_requirements")
    .select("id,attachment_path")
    .eq("id", new URL(_request.url).searchParams.get("requirementId") || "")
    .eq("tender_id", id)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 400 });
  if (!requirement) return NextResponse.json({ error: "Checklist item not found." }, { status: 404 });

  const { error } = await context.supabase!.from("tender_requirements")
    .delete()
    .eq("id", requirement.id)
    .eq("tender_id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "55000" ? 409 : 400 });
  if (requirement.attachment_path) {
    await context.supabase!.storage.from("betanor-tender-checklists").remove([requirement.attachment_path]);
  }
  return NextResponse.json({ deleted: true });
}
