import { NextResponse } from "next/server";

import { canReadEmployment, employmentContext } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; versionId: string }> }) {
  const { id, versionId } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canReadEmployment(access)) {
    return NextResponse.json({ error: "Employment agreement access is required." }, { status: 403 });
  }
  const { data, error } = await supabase.rpc("get_employment_contract_version_snapshot", { p_version_id: versionId });
  if (error || !data) {
    const status = error?.code === "42501" ? 403 : error?.code === "P0002" ? 404 : 400;
    return NextResponse.json({ error: error?.message || "Agreement version could not be found." }, { status });
  }
  const version = data as Record<string, unknown>;
  if (!(version.snapshot && typeof version.snapshot === "object")) {
    return NextResponse.json({ error: "Agreement version snapshot is unavailable." }, { status: 404 });
  }
  // The RPC checks access for the owning agreement; verify that the requested
  // route's agreement ID matches the returned historical record before reply.
  const { data: belongs, error: belongsError } = await supabase.from("employment_contract_versions").select("id").eq("id", versionId).eq("contract_id", id).maybeSingle();
  if (belongsError || !belongs) return NextResponse.json({ error: "Agreement version could not be found." }, { status: 404 });
  return NextResponse.json({ version });
}
