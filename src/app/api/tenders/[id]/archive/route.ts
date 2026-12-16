import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.archive")) {
    return NextResponse.json({ error: "Tender archive permission is required." }, { status: 403 });
  }
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length > 2000) return NextResponse.json({ error: "Enter an archive reason under 2,000 characters." }, { status: 422 });
  const { data, error } = await supabase.rpc("archive_tender", { tender_id_input: id, reason_input: reason });
  if (error) return NextResponse.json({ error: error.message || "Tender could not be archived." }, { status: error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "22023" ? 422 : error.code === "55000" ? 409 : 400 });
  return NextResponse.json({ tender: data, message: "Tender archived. Its information and attachments are preserved." });
}
