import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";
import { parseEmploymentStatutoryRule } from "@/lib/employment/statutory-rules";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

export async function GET() {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || (!access.permissions.has("employment.statutory.manage") && !access.permissions.has("payroll.manage"))) return fail("Statutory rule access is required.", 403);
  const { data, error } = await supabase.from("employment_statutory_rules").select("id,rule_code,effective_from,effective_to,values,source_reference,created_at,configured_by").eq("workspace_id", access.workspaceId).order("effective_from", { ascending: false }).limit(100);
  return error ? fail("Statutory rules could not be loaded.") : NextResponse.json({ rules: data ?? [] });
}

export async function POST(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.statutory.manage")) return fail("Statutory rule management access is required.", 403);
  try {
    const payload = parseEmploymentStatutoryRule(parseJsonObject(await request.json().catch(() => ({}))));
    const { data, error } = await supabase.from("employment_statutory_rules").insert({ workspace_id: access.workspaceId, ...payload, configured_by: access.userId }).select("id,rule_code,effective_from,effective_to,values,source_reference,created_at,configured_by").single();
    return error ? fail(error.message, error.code === "23505" ? 409 : 400) : NextResponse.json({ rule: data }, { status: 201 });
  } catch (caught) { return fail(caught instanceof Error ? caught.message : "Rule could not be saved.", 422); }
}
