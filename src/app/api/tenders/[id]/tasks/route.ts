import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const taskTypes = new Set(["PROPOSAL", "COST_PROPOSAL", "REQUIREMENT", "REVIEW", "OTHER"]);

async function context(tenderId: string, write = false) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const permitted = access.permissions.has("tender.edit") || access.permissions.has("task.assign");
  if (!access.isActive || !access.workspaceId || !access.userId || write && !permitted || !write && !access.permissions.has("tender.read") && !access.permissions.has("tender.view_all")) return { error: NextResponse.json({ error: "Tender task access is required." }, { status: 403 }) };
  const { data: tender } = await supabase.from("tenders").select("id,workspace_id,status,archived_at").eq("id", tenderId).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return { error: NextResponse.json({ error: "Tender not found." }, { status: 404 }) };
  if (write && (tender.archived_at || tender.status === "SUBMITTED")) return { error: NextResponse.json({ error: "This tender is locked." }, { status: 409 }) };
  return { supabase, access, tender };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await context(id);
  if (result.error) return result.error;
  const { data: links, error } = await result.supabase!.from("tender_task_links").select("task_id,task_type,created_at").eq("tender_id", id).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Tender task links could not be loaded." }, { status: 400 });
  const ids = (links ?? []).map((link) => link.task_id);
  const { data: tasks } = ids.length ? await result.supabase!.from("tasks").select("id,task_code,title,status,due_on").in("id", ids) : { data: [] as Array<{ id: string; task_code: string | null; title: string; status: string; due_on: string | null }> };
  return NextResponse.json({ links: links ?? [], tasks: tasks ?? [] });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await context(id, true);
  if (result.error) return result.error;
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const taskId = typeof body.taskId === "string" ? body.taskId : "";
  const taskType = typeof body.taskType === "string" && taskTypes.has(body.taskType) ? body.taskType : "OTHER";
  if (!taskId) return NextResponse.json({ error: "Choose an existing task." }, { status: 422 });
  const { data: task } = await result.supabase!.from("tasks").select("id").eq("id", taskId).eq("workspace_id", result.access!.workspaceId!).maybeSingle();
  if (!task) return NextResponse.json({ error: "Choose a task from this workspace." }, { status: 404 });
  const { data: existing } = await result.supabase!.from("tender_task_links").select("task_id").eq("tender_id", id).eq("task_id", taskId).maybeSingle();
  if (!existing) {
    const { error } = await result.supabase!.from("tender_task_links").insert({ tender_id: id, task_id: taskId, task_type: taskType });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }
  await result.supabase!.from("tender_activities").insert({ tender_id: id, activity_type: "TASK_LINKED", body: "An existing task was linked to tender preparation.", actor_id: result.access!.userId, metadata: { task_id: taskId, task_type: taskType } });
  return NextResponse.json({ linked: true }, { status: 201 });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await context(id, true);
  if (result.error) return result.error;
  const taskId = new URL(request.url).searchParams.get("taskId") || "";
  if (!taskId) return NextResponse.json({ error: "Choose a linked task." }, { status: 422 });
  const { error } = await result.supabase!.from("tender_task_links").delete().eq("tender_id", id).eq("task_id", taskId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await result.supabase!.from("tender_activities").insert({ tender_id: id, activity_type: "TASK_UNLINKED", body: "A task was unlinked from tender preparation.", actor_id: result.access!.userId, metadata: { task_id: taskId } });
  return NextResponse.json({ deleted: true });
}
