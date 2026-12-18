import { NextResponse } from "next/server";

import { canManageEmployment, employmentContext, parseJsonObject } from "@/lib/employment/server";
import { isEmploymentClauseFieldKey } from "@/lib/employment/clause-templates";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const columns = "id,field_key,name,content,is_active,created_at,updated_at";

function clausePayload(body: Record<string, unknown>) {
  const fieldKey = body.field_key;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 10000) : "";
  if (!isEmploymentClauseFieldKey(fieldKey)) return { error: "Choose a valid agreement field." } as const;
  if (!name) return { error: "Enter a template name." } as const;
  if (!content) return { error: "Enter the clause text to save." } as const;
  return { value: { field_key: fieldKey, name, content, is_active: body.is_active !== false } } as const;
}

export async function GET() {
  const { supabase, access } = await employmentContext();
  const canRead = access.permissions.has("employment.template.manage") || canManageEmployment(access)
    || access.permissions.has("employment.contract.read_all") || access.permissions.has("hr.read");
  if (!access.workspaceId || !canRead) return fail("Employment clause access is required.", 403);
  const { data, error } = await supabase.from("employment_clause_templates").select(columns)
    .eq("workspace_id", access.workspaceId).order("field_key").order("name").limit(500);
  return error ? fail(error.message, 400) : NextResponse.json({ templates: data ?? [] });
}

export async function POST(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return fail("Clause template management access is required.", 403);
  const parsed = clausePayload(parseJsonObject(await request.json().catch(() => ({}))));
  if ("error" in parsed && parsed.error) return fail(parsed.error, 422);
  const { data, error } = await supabase.from("employment_clause_templates")
    .insert({ workspace_id: access.workspaceId, ...parsed.value, created_by: access.userId, updated_by: access.userId })
    .select(columns).single();
  return error ? fail(error.code === "23505" ? "A template with this name already exists for that field." : error.message, error.code === "23505" ? 409 : 400)
    : NextResponse.json({ template: data }, { status: 201 });
}
