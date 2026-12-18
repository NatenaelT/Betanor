import { NextResponse } from "next/server";

import { canManageEmployment, canReadEmployment, employmentContext, parseJsonObject } from "@/lib/employment/server";
import { employmentContractPayload } from "@/lib/employment/contracts";

export const dynamic = "force-dynamic";

function errorResponse(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
function clean(value: string | null, max = 100) { return (value ?? "").trim().slice(0, max); }

export async function GET(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canReadEmployment(access)) return errorResponse("Employment agreement access is required.", 403);
  const query = new URL(request.url).searchParams;
  const page = Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(query.get("pageSize") ?? "25", 10) || 25));
  const status = clean(query.get("status"));
  const allowed = new Set(["draft", "in_review", "approved", "published", "signed", "active", "expired", "terminated", "archived", "cancelled"]);
  const { data, error } = await supabase.rpc("list_employment_contracts", {
    p_workspace_id: access.workspaceId,
    p_page: page,
    p_page_size: pageSize,
    p_search: clean(query.get("search"), 80) || null,
    p_status: allowed.has(status) ? status : null,
  });
  if (error) return errorResponse("Employment agreements could not be loaded.", 400);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canManageEmployment(access)) return errorResponse("Employment agreement management access is required.", 403);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const employeeId = typeof body.employee_id === "string" ? body.employee_id.trim() : "";
  if (!employeeId) return errorResponse("Select an employee.", 422);
  const payload = employmentContractPayload(body);
  if (payload.title.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(payload.starts_on)) return errorResponse("Agreement title and start date are required.", 422);
  if (payload.ends_on && !/^\d{4}-\d{2}-\d{2}$/.test(payload.ends_on)) return errorResponse("Enter a valid end date.", 422);
  if (payload.ends_on && payload.ends_on < payload.starts_on) return errorResponse("The end date must be on or after the start date.", 422);
  const { data, error } = await supabase.rpc("create_employment_contract_draft", { p_employee_id: employeeId, p_payload: payload });
  if (error) return errorResponse(error.message, error.code === "23505" ? 409 : error.code === "42501" ? 403 : 400);
  return NextResponse.json({ agreement: data }, { status: 201 });
}
