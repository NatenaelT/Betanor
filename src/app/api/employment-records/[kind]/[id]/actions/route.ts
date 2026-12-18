import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const permitted = (permissions: Set<string>, ...codes: string[]) => codes.some((code) => permissions.has(code));

export async function POST(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return fail("Sign in to continue.", 401);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const action = typeof body.action === "string" ? body.action : "";
  const allowed = (permission: string | string[]) => permitted(access.permissions, ...(Array.isArray(permission) ? permission : [permission]));

  if (kind === "compensation" && action === "approve") {
    if (!allowed(["employment.compensation.manage", "hr.manage"])) return fail("Compensation approval access is required.", 403);
    const { data, error } = await supabase.rpc("approve_employment_compensation_item", { p_item_id: id });
    return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
  }
  if (kind === "commission") {
    if (!allowed("employment.commission.manage")) return fail("Commission management access is required.", 403);
    if (!["approve", "reject", "reverse"].includes(action)) return fail("Unsupported commission action.", 422);
    const { data, error } = await supabase.rpc("transition_employment_commission_entry", { p_entry_id: id, p_action: action });
    return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
  }
  if (kind === "commission_rule") {
    if (!allowed("employment.commission.manage")) return fail("Commission rule access is required.", 403);
    if (!["activate", "deactivate", "archive"].includes(action)) return fail("Unsupported commission rule action.", 422);
    const { data, error } = await supabase.rpc("transition_employment_commission_rule", { p_rule_id: id, p_action: action });
    return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
  }
  if (kind === "deliverable") {
    const isManager = allowed(["employment.deliverable.manage", "hr.manage"]);
    if (!["start","submit","review","accept","revise"].includes(action)) return fail("Unsupported deliverable action.", 422);
    if (["review","accept","revise"].includes(action) && !isManager) return fail("Deliverable review access is required.", 403);
    const { data, error } = await supabase.rpc("transition_employment_deliverable", { p_deliverable_id:id, p_action:action });
    return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record:data });
  }
  if (kind === "review") {
    if (action === "submit") {
      if (!allowed(["employment.performance.manage", "kpi.review"])) return fail("Performance review access is required.", 403);
      const { data, error } = await supabase.rpc("submit_employment_performance_review", { p_review_id: id });
      return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
    }
    if (action === "approve") {
      if (!allowed(["employment.performance.manage", "kpi.review"])) return fail("Performance review access is required.", 403);
      const { data, error } = await supabase.rpc("approve_employment_performance_review", { p_review_id: id });
      return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
    }
    if (action === "acknowledge") {
      const { data, error } = await supabase.rpc("acknowledge_employment_performance_review", { p_review_id: id, p_employee_comment: typeof body.comment === "string" ? body.comment.slice(0, 4000) : null });
      return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
    }
  }
  if (kind === "amendment") {
    if (!["submit", "approve", "apply", "cancel"].includes(action)) return fail("Unsupported amendment action.", 422);
    const { data, error } = await supabase.rpc("transition_employment_contract_amendment", { p_amendment_id: id, p_action: action });
    return error ? fail(error.message, error.code === "42501" ? 403 : 409) : NextResponse.json({ record: data });
  }
  return fail("This action is not available.", 422);
}
