import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";
import { isEmploymentClauseFieldKey } from "@/lib/employment/clause-templates";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const columns = "id,field_key,name,content,is_active,created_at,updated_at";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return fail("Clause template management access is required.", 403);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  if (!isEmploymentClauseFieldKey(body.field_key)) return fail("Choose a valid agreement field.", 422);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 10000) : "";
  if (!name || !content) return fail("Template name and clause text are required.", 422);
  const { data, error } = await supabase.from("employment_clause_templates")
    .update({ field_key: body.field_key, name, content, is_active: body.is_active !== false, updated_by: access.userId, updated_at: new Date().toISOString() })
    .eq("id", id).eq("workspace_id", access.workspaceId).select(columns).maybeSingle();
  return error || !data ? fail(error?.code === "23505" ? "A template with this name already exists for that field." : error?.message || "Template not found.", error?.code === "23505" ? 409 : 400)
    : NextResponse.json({ template: data });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.permissions.has("employment.template.manage")) return fail("Clause template management access is required.", 403);
  const { data, error } = await supabase.from("employment_clause_templates").delete()
    .eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle();
  return error || !data ? fail(error?.message || "Template not found.", 400) : NextResponse.json({ deleted: true });
}
