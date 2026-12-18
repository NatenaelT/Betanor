import { NextResponse } from "next/server";

import { employmentContext, getEmploymentAgreement, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
function text(value: unknown, max = 3000) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function date(value: unknown) { const item = text(value, 10); return /^\d{4}-\d{2}-\d{2}$/.test(item) ? item : null; }
function number(value: unknown) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; }

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return fail("Sign in to manage employment records.", 401);
  const { data: detail, error: detailError } = await getEmploymentAgreement(supabase, id);
  if (detailError || !detail?.agreement || !detail.employee) return fail(detailError?.message || "Agreement not found.", 404);
  const agreement = detail.agreement;
  if (agreement.workspace_id !== access.workspaceId) return fail("Agreement access is required.", 403);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const kind = text(body.kind, 40);
  if (kind === "compensation") {
    if (!access.permissions.has("employment.compensation.manage") && !access.permissions.has("hr.manage")) return fail("Compensation management access is required.", 403);
    const label = text(body.label, 160); const componentCode = text(body.component_code, 60).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    const amountValue = number(body.amount); const effectiveFrom = date(body.effective_from);
    if (!label || !componentCode || amountValue === null || amountValue < 0 || !effectiveFrom) return fail("Enter a compensation name, amount and effective date.", 422);
    const { data, error } = await supabase.from("employment_compensation_items").insert({ workspace_id: access.workspaceId, employee_id: agreement.employee_id, contract_id: id, component_code: componentCode, label, amount: amountValue, currency_code: text(body.currency_code, 3) || agreement.currency_code || "ETB", frequency: ["monthly", "annual", "one_time", "per_unit"].includes(text(body.frequency)) ? text(body.frequency) : "monthly", effective_from: effectiveFrom, effective_to: date(body.effective_to), taxable: body.taxable !== false, pensionable: body.pensionable === true, notes: text(body.notes, 2000) || null, status: "draft", created_by: access.userId }).select("id,label,amount,currency_code,frequency,effective_from,effective_to,taxable,pensionable,status").single();
    if (error) return fail(error.message, 400);
    return NextResponse.json({ record: data }, { status: 201 });
  }
  if (kind === "commission_rule") {
    if (!access.permissions.has("employment.commission.manage")) return fail("Commission rule access is required.", 403);
    const name = text(body.name, 160); const rate = number(body.rate); const effectiveFrom = date(body.effective_from);
    const basis = text(body.basis, 50);
    const allowed = ["successful_sales", "accepted_quotation", "awarded_tender", "collected_payment", "revenue", "gross_margin", "completed_assignment", "fixed_amount", "percentage_of_collected_revenue", "percentage_of_gross_margin", "per_unit", "other"];
    if (!name || rate === null || rate < 0 || !effectiveFrom || !allowed.includes(basis)) return fail("Enter a rule name, valid basis, rate and effective date.", 422);
    const { data, error } = await supabase.from("employment_commission_rules").insert({ workspace_id: access.workspaceId, name, employee_id: agreement.employee_id, contract_id: id, basis, rate, currency_code: text(body.currency_code, 3) || agreement.currency_code || "ETB", effective_from: effectiveFrom, effective_to: date(body.effective_to), payment_schedule: ["monthly", "quarterly", "on_collection", "on_acceptance", "one_time"].includes(text(body.payment_schedule)) ? text(body.payment_schedule) : "monthly", minimum_basis_amount: number(body.minimum_basis_amount) ?? 0, maximum_amount: number(body.maximum_amount), eligibility_conditions: body.eligibility_conditions && typeof body.eligibility_conditions === "object" && !Array.isArray(body.eligibility_conditions) ? body.eligibility_conditions : {}, status: "draft", created_by: access.userId }).select("id,name,basis,rate,currency_code,effective_from,effective_to,payment_schedule,status").single();
    if (error) return fail(error.message, 400);
    return NextResponse.json({ record: data }, { status: 201 });
  }
  if (kind === "commission") {
    if (!access.permissions.has("employment.commission.manage")) return fail("Commission management access is required.", 403);
    const description = text(body.description, 300); const amountValue = number(body.amount); const earnedOn = date(body.earned_on);
    if (!description || amountValue === null || amountValue < 0 || !earnedOn) return fail("Enter a commission description, amount and earned date.", 422);
    const { data, error } = await supabase.from("employment_commission_entries").insert({ workspace_id: access.workspaceId, employee_id: agreement.employee_id, contract_id: id, rule_id: text(body.rule_id) || null, description, source_reference: text(body.source_reference, 140) || null, basis_amount: Math.max(0, number(body.basis_amount) ?? 0), amount: amountValue, currency_code: text(body.currency_code, 3) || agreement.currency_code || "ETB", earned_on: earnedOn, status: "pending", created_by: access.userId }).select("id,description,source_reference,basis_amount,amount,currency_code,earned_on,status").single();
    if (error) return fail(error.message, error.code === "23505" ? 409 : 400);
    return NextResponse.json({ record: data }, { status: 201 });
  }
  if (kind === "deliverable") {
    if (!access.permissions.has("employment.deliverable.manage") && !access.permissions.has("hr.manage")) return fail("Deliverable management access is required.", 403);
    if (!["signed", "active", "expiring", "suspended"].includes(String(agreement.workflow_status))) return fail("Deliverables can be assigned after the agreement is executed.", 409);
    const title = text(body.title, 180); const dueOn = date(body.due_on);
    if (!title) return fail("Deliverable title is required.", 422);
    const { data, error } = await supabase.rpc("create_employment_deliverable_task", { p_employee_id: String(agreement.employee_id), p_contract_id: id, p_title: title, p_description: text(body.description, 4000) || null, p_due_on: dueOn, p_project_id: text(body.project_id) || null });
    if (error || !data) return fail(error?.message || "Could not create the deliverable task.", error?.code === "42501" ? 403 : 400);
    const result = data as { deliverable?: { id?: string }; task_id?: string };
    const deliverableId = result.deliverable?.id;
    if (!deliverableId) return fail("The linked task was created, but the deliverable was not returned.", 500);
    const { data: saved, error: updateError } = await supabase.from("employment_deliverables").update({ expected_output: text(body.expected_output, 3000) || null, acceptance_criteria: text(body.acceptance_criteria, 3000) || null, starts_on: date(body.starts_on), weight: number(body.weight), payment_amount: number(body.payment_amount), reviewer_id: text(body.reviewer_id) || null }).eq("id", deliverableId).select("id,title,expected_output,acceptance_criteria,due_on,status,task_id,project_id,weight,payment_amount").single();
    if (updateError) return fail(`The task was created, but deliverable details need review: ${updateError.message}`, 400);
    return NextResponse.json({ record: saved, taskId: result.task_id }, { status: 201 });
  }
  if (kind === "amendment") {
    if (!access.permissions.has("employment.contract.manage") && !access.permissions.has("hr.manage")) return fail("Agreement amendment access is required.", 403);
    const effectiveOn = date(body.effective_on); const reason = text(body.reason, 3000); const amendmentType = text(body.amendment_type, 40);
    const proposed = parseJsonObject(body.proposed_changes);
    if (!effectiveOn || !reason || !["compensation", "role", "department", "scope", "schedule", "benefits", "term", "other"].includes(amendmentType)) return fail("Select an amendment type, effective date and reason.", 422);
    const { data, error } = await supabase.rpc("create_employment_contract_amendment", { p_contract_id: id, p_effective_on: effectiveOn, p_amendment_type: amendmentType, p_reason: reason, p_proposed_changes: proposed });
    if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
    return NextResponse.json({ record: data }, { status: 201 });
  }
  if (kind === "review") {
    if (!access.permissions.has("employment.performance.manage") && !access.permissions.has("kpi.review")) return fail("Performance review access is required.", 403);
    const periodStart = date(body.period_start); const periodEnd = date(body.period_end);
    const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
    if (!periodStart || !periodEnd || periodEnd < periodStart || items.length < 1) return fail("Provide a valid review period and at least one objective criterion.", 422);
    const normalizedItems = items.map((item) => parseJsonObject(item)).map((item) => ({ criterion: text(item.criterion, 240), measurement_method: ["higher_is_better", "lower_is_better", "binary"].includes(text(item.measurement_method)) ? text(item.measurement_method) : "higher_is_better", baseline_value: number(item.baseline_value), target_value: number(item.target_value), actual_value: number(item.actual_value), weight: number(item.weight), measurement_frequency: ["weekly","monthly","quarterly","annual"].includes(text(item.measurement_frequency)) ? text(item.measurement_frequency) : "monthly", data_source: text(item.data_source,300) || null, evidence: text(item.evidence, 2000) || null, reviewer_comment: text(item.reviewer_comment, 2000) || null, kpi_id: text(item.kpi_id) || null, deliverable_id: text(item.deliverable_id) || null }));
    const totalWeight=normalizedItems.reduce((sum,item)=>sum+Number(item.weight||0),0);
    if (normalizedItems.some((item) => !item.criterion || item.target_value===null || item.actual_value===null || item.weight === null || item.weight <= 0 || item.weight > 100) || Math.abs(totalWeight-100)>0.01) return fail("Each criterion needs an objective target and actual result; weights must total 100%.", 422);
    const { data, error } = await supabase.rpc("create_employment_performance_review", { p_contract_id:id, p_period_start:periodStart, p_period_end:periodEnd, p_next_review_on:date(body.next_review_on), p_summary:text(body.summary,4000)||null, p_items:normalizedItems });
    if (error || !data) return fail(error?.message || "Could not create the performance review.", error?.code === "42501" ? 403 : 400);
    const result = data as { review?: Record<string, unknown>; items?: unknown[] };
    return NextResponse.json({ record:result.review, items:result.items ?? [] }, { status:201 });
  }
  return fail("Unsupported employment record type.", 422);
}
