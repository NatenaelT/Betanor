import { zipSync, strToU8 } from "fflate";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.read") && !access.permissions.has("tender.view_all")) return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  const { data: tender } = await supabase.from("tenders").select("id,reference_number,title,procuring_organization,submission_deadline,source_url").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const ids = new URL(request.url).searchParams.getAll("documentId").slice(0, 200);
  const { data: requirements, error } = ids.length
    ? await supabase.from("tender_requirements").select("id,title,category,is_mandatory,is_complete,review_status,attachment_path,attachment_file_name").eq("tender_id", id).in("id", ids).eq("review_status", "APPROVED").not("attachment_path", "is", null)
    : { data: [], error: null };
  if (ids.length && (requirements ?? []).length !== ids.length) return NextResponse.json({ error: "Only approved, attached tender documents can be packaged." }, { status: 422 });
  if (error) return NextResponse.json({ error: "Tender package files could not be checked." }, { status: 400 });
  const entries: Record<string, Uint8Array> = {};
  const lines = ["BETANOR TENDER SUBMISSION PACKAGE", `Reference: ${tender.reference_number}`, `Tender: ${tender.title}`, `Organization: ${tender.procuring_organization || "Not recorded"}`, `Deadline: ${tender.submission_deadline || "Not recorded"}`, `Original source: ${tender.source_url || "Not recorded"}`, "", "Selected files:"];
  for (const item of requirements ?? []) {
    if (!item.attachment_path) continue;
    const { data: file, error: fileError } = await supabase.storage.from("betanor-tender-checklists").download(item.attachment_path);
    if (fileError || !file) return NextResponse.json({ error: `The file “${item.attachment_file_name || item.title}” could not be read for the submission package.` }, { status: 502 });
    const safeName = (item.attachment_file_name || `${item.title}.file`).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 150);
    entries[`Supporting documents/${safeName}`] = new Uint8Array(await file.arrayBuffer());
    lines.push(`- ${item.category || "Other"}: ${safeName}${item.is_mandatory ? " (mandatory)" : ""}${item.is_complete ? " (complete)" : " (not marked complete)"}`);
  }
  if (Object.keys(entries).length === 0) lines.push("- No files selected");
  entries["submission-index.txt"] = strToU8(lines.join("\n"));
  const archive = zipSync(entries, { level: 6 });
  const name = tender.reference_number.replace(/[^A-Za-z0-9-_]/g, "_");
  return new NextResponse(new Uint8Array(archive), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}-submission-package.zip"`, "Cache-Control": "private, no-store" } });
}
