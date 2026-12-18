import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const response = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const allowedTypes = new Set(["full_time","part_time","permanent","fixed_term","temporary","probationary","consultancy","freelance","commission_based","deliverable_based","project_based","internship","retainer","independent_contractor","service_agreement"]);
function dataOf(body: Record<string, unknown>) {
  const fields = parseJsonObject(body.fields);
  const safeFields: Record<string, unknown> = {};
  for (const key of ["currency_code","payment_frequency","work_arrangement","pension_eligible","scope_of_work","responsibilities","payment_terms","confidentiality_terms","intellectual_property_terms","termination_conditions","renewal_terms"]) {
    const value = fields[key];
    if (typeof value === "string") safeFields[key] = value.trim().slice(0, 6000);
    else if (typeof value === "boolean" && key === "pension_eligible") safeFields[key] = value;
  }
  const clauses = Array.isArray(body.clauses) ? body.clauses.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 240)).filter(Boolean).slice(0, 30) : [];
  const type = typeof body.employment_type === "string" && allowedTypes.has(body.employment_type) ? body.employment_type : "full_time";
  return { name: typeof body.name === "string" ? body.name.trim().slice(0, 160) : "", employment_type: type, department_id: typeof body.department_id === "string" && body.department_id ? body.department_id : null, position_id: typeof body.position_id === "string" && body.position_id ? body.position_id : null, clauses, fields: safeFields, is_active: body.is_active !== false };
}

export async function GET() {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || (!access.permissions.has("employment.template.manage") && !access.permissions.has("employment.contract.read_all"))) return response("Template access is required.", 403);
  const { data, error } = await supabase.from("employment_contract_templates").select("id,name,employment_type,department_id,position_id,clauses,fields,is_active,created_at,updated_at").eq("workspace_id", access.workspaceId).order("updated_at", { ascending: false }).limit(100);
  return error ? response(error.message, 400) : NextResponse.json({ templates: data ?? [] });
}

export async function POST(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return response("Template management access is required.", 403);
  const body = dataOf(parseJsonObject(await request.json().catch(() => ({}))));
  if (body.name.length < 3) return response("Enter a template name.", 422);
  const { data, error } = await supabase.from("employment_contract_templates").insert({ workspace_id: access.workspaceId, ...body, created_by: access.userId, updated_by: access.userId }).select("id,name,employment_type,department_id,position_id,clauses,fields,is_active,created_at,updated_at").single();
  return error ? response(error.message, error.code === "23505" ? 409 : 400) : NextResponse.json({ template: data }, { status: 201 });
}
