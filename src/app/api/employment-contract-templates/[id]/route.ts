import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const types = new Set(["full_time","part_time","permanent","fixed_term","temporary","probationary","consultancy","freelance","commission_based","deliverable_based","project_based","internship","retainer","independent_contractor","service_agreement"]);
function payload(body: Record<string, unknown>) {
  const fields = parseJsonObject(body.fields); const safeFields: Record<string, unknown> = {};
  for (const key of ["currency_code","payment_frequency","work_arrangement","scope_of_work","responsibilities","payment_terms","confidentiality_terms","intellectual_property_terms","termination_conditions","renewal_terms"]) if (typeof fields[key] === "string") safeFields[key] = String(fields[key]).trim().slice(0,6000);
  if (typeof fields.pension_eligible === "boolean") safeFields.pension_eligible = fields.pension_eligible;
  const clauses = Array.isArray(body.clauses) ? body.clauses.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0,240)).filter(Boolean).slice(0,30) : [];
  return { name: typeof body.name === "string" ? body.name.trim().slice(0,160) : "", employment_type: typeof body.employment_type === "string" && types.has(body.employment_type) ? body.employment_type : "full_time", department_id: typeof body.department_id === "string" && body.department_id ? body.department_id : null, position_id: typeof body.position_id === "string" && body.position_id ? body.position_id : null, clauses, fields: safeFields, is_active: body.is_active !== false };
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return fail("Template management access is required.",403);
  const body = payload(parseJsonObject(await request.json().catch(() => ({})))); if (body.name.length < 3) return fail("Enter a template name.",422);
  const { data, error } = await supabase.from("employment_contract_templates").update({ ...body, updated_by: access.userId }).eq("id",id).eq("workspace_id",access.workspaceId).select("id,name,employment_type,department_id,position_id,clauses,fields,is_active,created_at,updated_at").maybeSingle();
  return error || !data ? fail(error?.message || "Template not found.",error?.code === "23505" ? 409 : 400) : NextResponse.json({ template:data });
}
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return fail("Template management access is required.",403);
  const { data, error } = await supabase.from("employment_contract_templates").update({ is_active:false, updated_by:access.userId }).eq("id",id).eq("workspace_id",access.workspaceId).select("id").maybeSingle();
  return error || !data ? fail(error?.message || "Template not found.",400) : NextResponse.json({ archived:true });
}
