import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";
import { parseEmploymentStatutoryRule } from "@/lib/employment/statutory-rules";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(new Date());

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.statutory.manage")) return fail("Statutory rule management access is required.", 403);
  try {
    const payload = parseEmploymentStatutoryRule(parseJsonObject(await request.json().catch(() => ({}))));
    const { data, error } = await supabase.from("employment_statutory_rules").update(payload).eq("id", id).eq("workspace_id", access.workspaceId).gt("effective_from", today()).select("id,rule_code,effective_from,effective_to,values,source_reference,created_at,configured_by").maybeSingle();
    return error || !data ? fail(error?.message || "Only future rules can be changed.", 400) : NextResponse.json({ rule: data });
  } catch (caught) { return fail(caught instanceof Error ? caught.message : "Rule could not be updated.", 422); }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.statutory.manage")) return fail("Statutory rule management access is required.", 403);
  const { data, error } = await supabase.from("employment_statutory_rules").delete().eq("id", id).eq("workspace_id", access.workspaceId).gt("effective_from", today()).select("id").maybeSingle();
  return error || !data ? fail(error?.message || "Only future rules can be deleted.", 400) : NextResponse.json({ deleted: true });
}
