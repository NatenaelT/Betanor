import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

function statusFor(errorCode?: string) {
  if (errorCode === "42501") return 403;
  if (errorCode === "P0002") return 404;
  if (errorCode === "22023") return 422;
  if (errorCode === "55000") return 409;
  return 400;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.decide")) {
    return NextResponse.json({ error: "Tender decision permission is required." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const decision = typeof body.decision === "string" ? body.decision.trim().toUpperCase() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (decision !== "GO" && decision !== "NO_GO") return NextResponse.json({ error: "Choose GO or NO-GO." }, { status: 422 });
  if (decision === "NO_GO" && !reason) return NextResponse.json({ error: "Enter a reason for the NO-GO decision." }, { status: 422 });
  if (reason.length > 2000) return NextResponse.json({ error: "Decision reason must be 2,000 characters or fewer." }, { status: 422 });

  const { data, error } = await supabase.rpc("record_tender_decision", {
    tender_id_input: id,
    decision_input: decision,
    reason_input: reason || null,
  });
  if (error) return NextResponse.json({ error: error.message || "Tender decision could not be saved." }, { status: statusFor(error.code) });
  return NextResponse.json({ tender: data, decision, message: decision === "GO" ? "Tender approved GO and moved into Tender Management." : "Tender marked NO-GO and moved to Archived Tenders." });
}
