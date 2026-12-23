import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const maxFileSize = 50 * 1024 * 1024;
const allowedTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/jpeg",
  "image/png",
  "text/plain",
]);

async function context(tenderId: string, requirementId: string, requireEdit = false) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const requiredPermission = requireEdit ? "tender.edit" : "tender.read";
  if (!access.workspaceId || !access.permissions.has(requiredPermission)) {
    return { error: NextResponse.json({ error: "Tender access is required." }, { status: 403 }) };
  }
  const { data: tender } = await supabase.from("tenders").select("id,status")
    .eq("id", tenderId).eq("workspace_id", access.workspaceId).maybeSingle();
  const { data: requirement } = await supabase.from("tender_requirements")
    .select("id,attachment_path,attachment_file_name,attachment_mime_type,attachment_size_bytes")
    .eq("id", requirementId).eq("tender_id", tenderId).maybeSingle();
  if (!tender || !requirement) return { error: NextResponse.json({ error: "Checklist item not found." }, { status: 404 }) };
  if (requireEdit && tender.status === "SUBMITTED") {
    return { error: NextResponse.json({ error: "Submitted tender checklist files are locked." }, { status: 409 }) };
  }
  return { supabase, access, tender, requirement };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; requirementId: string }> }) {
  const { id, requirementId } = await params;
  const result = await context(id, requirementId);
  if (result.error) return result.error;
  if (!result.requirement!.attachment_path) return NextResponse.json({ error: "No file is attached." }, { status: 404 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  const fileName = result.requirement!.attachment_file_name || "tender-attachment";
  const { data, error } = await result.supabase!.storage.from("betanor-tender-checklists")
    .createSignedUrl(result.requirement!.attachment_path, 60, download ? { download: fileName } : undefined);
  if (error || !data?.signedUrl) return NextResponse.json({ error: error?.message || "File link could not be created." }, { status: 502 });
  return NextResponse.redirect(data.signedUrl);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string; requirementId: string }> }) {
  const { id, requirementId } = await params;
  const result = await context(id, requirementId, true);
  if (result.error) return result.error;
  const body = await request.json().catch(() => ({}));
  const path = typeof body.storagePath === "string" ? body.storagePath : "";
  const fileName = typeof body.fileName === "string" ? body.fileName.trim().slice(0, 200) : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType.slice(0, 180) : "";
  const sizeBytes = Number(body.sizeBytes);
  const prefix = `${id}/${requirementId}/`;
  const leafName = path.startsWith(prefix) ? path.slice(prefix.length) : "";
  const safeName = fileName.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-120) || "attachment";
  if (!fileName || !leafName || leafName.includes("/") || !leafName.endsWith(`-${safeName}`)
    || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
    return NextResponse.json({ error: "Upload metadata is invalid." }, { status: 422 });
  }
  if (sizeBytes > maxFileSize) return NextResponse.json({ error: "Checklist files may be up to 50 MB each." }, { status: 413 });
  if (!allowedTypes.has(mimeType)) return NextResponse.json({ error: "Use a PDF, Office document, PNG/JPEG image, or plain-text file." }, { status: 415 });

  const { data: storageFiles, error: storageError } = await result.supabase!.storage.from("betanor-tender-checklists")
    .list(`${id}/${requirementId}`, { limit: 10, search: leafName });
  const uploadedFile = (storageFiles ?? []).find((file) => file.name === leafName);
  const actualSize = Number(uploadedFile?.metadata?.size);
  if (storageError || !uploadedFile || !Number.isSafeInteger(actualSize) || actualSize !== sizeBytes) {
    return NextResponse.json({ error: "The resumable upload could not be verified. Please retry." }, { status: 409 });
  }

  const { error: updateError } = await result.supabase!.from("tender_requirements")
    .update({
      attachment_path: path,
      attachment_file_name: fileName,
      attachment_mime_type: mimeType,
      attachment_size_bytes: actualSize,
      attachment_uploaded_at: new Date().toISOString(),
    })
    .eq("id", requirementId)
    .eq("tender_id", id);
  if (updateError) {
    await result.supabase!.storage.from("betanor-tender-checklists").remove([path]);
    return NextResponse.json({ error: updateError.message }, { status: updateError.code === "55000" ? 409 : 400 });
  }
  if (result.requirement!.attachment_path) {
    await result.supabase!.storage.from("betanor-tender-checklists").remove([result.requirement!.attachment_path]);
  }
  return NextResponse.json({ uploaded: true, fileName });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; requirementId: string }> }) {
  const { id, requirementId } = await params;
  const result = await context(id, requirementId, true);
  if (result.error) return result.error;
  if (!result.requirement!.attachment_path) return NextResponse.json({ removed: true });
  const oldPath = result.requirement!.attachment_path;
  const { error } = await result.supabase!.from("tender_requirements")
    .update({ attachment_path: null, attachment_file_name: null, attachment_mime_type: null, attachment_size_bytes: null, attachment_uploaded_at: null })
    .eq("id", requirementId)
    .eq("tender_id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "55000" ? 409 : 400 });
  const removed = await result.supabase!.storage.from("betanor-tender-checklists").remove([oldPath]);
  return NextResponse.json({ removed: true, cleanupWarning: removed.error?.message });
}
