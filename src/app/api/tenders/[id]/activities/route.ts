import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.read") && !access.permissions.has("tender.view_all")) return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  const { data: tender } = await supabase.from("tenders").select("id").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const { data, error } = await supabase.from("tender_activities").select("id,activity_type,body,actor_id,metadata,created_at").eq("tender_id", id).order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Tender history could not be loaded." }, { status: 400 });
  return NextResponse.json({ activities: data ?? [] });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.userId || !access.permissions.has("tender.edit")) return NextResponse.json({ error: "Tender edit permission is required." }, { status: 403 });
  const { data: tender } = await supabase.from("tenders").select("id,status,archived_at").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  if (tender.archived_at || tender.status === "SUBMITTED") return NextResponse.json({ error: "The tender history is read only." }, { status: 409 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const note = typeof body.body === "string" ? body.body.trim() : "";
  if (note.length < 2 || note.length > 5000) return NextResponse.json({ error: "Add a note of 2 to 5,000 characters." }, { status: 422 });
  const { data, error } = await supabase.from("tender_activities").insert({ tender_id: id, activity_type: "STAFF_NOTE", body: note, actor_id: access.userId, metadata: {} }).select("id,activity_type,body,actor_id,metadata,created_at").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ activity: data }, { status: 201 });
}
