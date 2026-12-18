import { NextResponse } from "next/server";

import { employmentContext, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
function clean(value: unknown, max = 3000) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function validDate(value: unknown) { const result = clean(value,10); return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : null; }
function numeric(value: unknown) { if (value === "" || value == null) return null; const result = Number(value); return Number.isFinite(result) ? result : null; }

export async function PATCH(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return fail("Sign in to update employment records.", 401);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  if (kind === "compensation") {
    if (!access.permissions.has("employment.compensation.manage") && !access.permissions.has("hr.manage")) return fail("Compensation management access is required.", 403);
    const patch = { label: clean(body.label,160), amount: numeric(body.amount), effective_from: validDate(body.effective_from), effective_to: validDate(body.effective_to), frequency: ["monthly","annual","one_time","per_unit"].includes(clean(body.frequency)) ? clean(body.frequency) : "monthly", taxable: body.taxable !== false, pensionable: body.pensionable === true, notes: clean(body.notes,2000) || null };
    const { data, error } = await supabase.from("employment_compensation_items").update(patch).eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id,label,amount,effective_from,effective_to,frequency,taxable,pensionable,status,notes").maybeSingle();
    if (error || !data) return fail(error?.message || "Only draft compensation items can be updated.", 409);
    return NextResponse.json({ record: data });
  }
  if (kind === "commission") {
    if (!access.permissions.has("employment.commission.manage")) return fail("Commission management access is required.", 403);
    const amount = numeric(body.amount); const earnedOn = validDate(body.earned_on); const description = clean(body.description,300);
    if (amount === null || amount < 0 || !earnedOn || !description) return fail("Enter a valid amount, date and commission description.", 422);
    const { data, error } = await supabase.from("employment_commission_entries").update({ amount, earned_on: earnedOn, description, source_reference: clean(body.source_reference,140) || null, basis_amount: Math.max(0,numeric(body.basis_amount) ?? 0) }).eq("id",id).eq("workspace_id",access.workspaceId).eq("status","pending").select("id,amount,earned_on,description,source_reference,basis_amount,status").maybeSingle();
    if (error || !data) return fail(error?.message || "Only pending commission entries can be updated.", 409);
    return NextResponse.json({ record: data });
  }
  if (kind === "deliverable") {
    const canManage = access.permissions.has("employment.deliverable.manage") || access.permissions.has("hr.manage");
    if (body.status) return fail("Use the deliverable actions to change status.", 422);
    const patch = canManage ? {
        title: clean(body.title,180) || undefined, description: clean(body.description,4000) || null,
        expected_output: clean(body.expected_output,3000) || null, acceptance_criteria: clean(body.acceptance_criteria,3000) || null,
        starts_on: validDate(body.starts_on), due_on: validDate(body.due_on), weight: numeric(body.weight),
        payment_amount: numeric(body.payment_amount), reviewer_id: clean(body.reviewer_id) || null,
      } : {
        evidence_notes: clean(body.evidence_notes,3000) || null,
        ...(body.completion_percentage != null ? { completion_percentage: Math.max(0,Math.min(99,numeric(body.completion_percentage) ?? 0)) } : {}),
      };
    const { data, error } = await supabase.from("employment_deliverables").update(patch).eq("id",id).eq("workspace_id",access.workspaceId).select("id,title,description,expected_output,acceptance_criteria,starts_on,due_on,status,weight,payment_amount,completion_percentage,evidence_notes,task_id,project_id,accepted_at").maybeSingle();
    if (error || !data) return fail(error?.message || "Deliverable update was denied.", error?.code === "42501" ? 403 : 409);
    return NextResponse.json({ record: data });
  }
  if (kind === "commission_rule") {
    if (!access.permissions.has("employment.commission.manage")) return fail("Commission rule access is required.", 403);
    const { data, error } = await supabase.from("employment_commission_rules").update({ name: clean(body.name,160), basis: ["successful_sales","accepted_quotation","awarded_tender","collected_payment","revenue","gross_margin","completed_assignment","fixed_amount","percentage_of_collected_revenue","percentage_of_gross_margin","per_unit","other"].includes(clean(body.basis)) ? clean(body.basis) : "other", rate: numeric(body.rate), effective_from: validDate(body.effective_from), effective_to: validDate(body.effective_to), payment_schedule: ["monthly","quarterly","on_collection","on_acceptance","one_time"].includes(clean(body.payment_schedule)) ? clean(body.payment_schedule) : "monthly", minimum_basis_amount: Math.max(0,numeric(body.minimum_basis_amount) ?? 0), maximum_amount: numeric(body.maximum_amount) }).eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id,name,basis,rate,effective_from,effective_to,status,payment_schedule,minimum_basis_amount,maximum_amount").maybeSingle();
    if (error || !data) return fail(error?.message || "Only a draft commission rule can be edited.", 409);
    return NextResponse.json({ record: data });
  }
  if (kind === "amendment") {
    if (!access.permissions.has("employment.contract.manage") && !access.permissions.has("hr.manage")) return fail("Agreement amendment access is required.", 403);
    const proposedChanges = parseJsonObject(body.proposed_changes);
    const { data, error } = await supabase.from("employment_contract_amendments").update({ effective_on: validDate(body.effective_on), amendment_type: clean(body.amendment_type,40), reason: clean(body.reason,3000), proposed_changes: proposedChanges }).eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id,amendment_number,effective_on,amendment_type,reason,status").maybeSingle();
    if (error || !data) return fail(error?.message || "Only a draft amendment can be updated.", 409);
    return NextResponse.json({ record: data });
  }
  if (kind === "review") {
    if (!access.permissions.has("employment.performance.manage") && !access.permissions.has("kpi.review")) return fail("Performance review access is required.", 403);
    const periodStart = validDate(body.period_start); const periodEnd = validDate(body.period_end);
    if (!periodStart || !periodEnd || periodEnd < periodStart) return fail("Enter a valid review period.", 422);
    const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
    const normalizedItems = items.map((item) => parseJsonObject(item)).map((item) => ({ criterion: clean(item.criterion,240), measurement_method: ["higher_is_better","lower_is_better","binary"].includes(clean(item.measurement_method)) ? clean(item.measurement_method) : "higher_is_better", baseline_value:numeric(item.baseline_value), target_value: numeric(item.target_value), actual_value: numeric(item.actual_value), weight: numeric(item.weight), measurement_frequency:["weekly","monthly","quarterly","annual"].includes(clean(item.measurement_frequency))?clean(item.measurement_frequency):"monthly", data_source:clean(item.data_source,300)||null, kpi_id:clean(item.kpi_id,36)||null, deliverable_id:clean(item.deliverable_id,36)||null, evidence: clean(item.evidence,2000) || null, reviewer_comment: clean(item.reviewer_comment,2000) || null }));
    const totalWeight = normalizedItems.reduce((sum,item)=>sum+Number(item.weight||0),0);
    if (!normalizedItems.length || normalizedItems.some((item) => !item.criterion || item.target_value === null || item.actual_value === null || item.weight === null || item.weight <= 0 || item.weight > 100) || Math.abs(totalWeight-100)>0.01) return fail("Review criteria need targets and actuals, with weights totaling 100%.",422);
    const { data, error } = await supabase.rpc("save_employment_performance_review", {
      p_review_id:id, p_period_start:periodStart, p_period_end:periodEnd,
      p_summary:clean(body.summary,4000)||null, p_next_review_on:validDate(body.next_review_on), p_items:normalizedItems,
    });
    if (error) return fail(error.message, error.code === "42501" ? 403 : 409);
    return NextResponse.json({record:data});
  }
  return fail("This employment record cannot be updated through this route.", 422);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return fail("Sign in to delete employment records.", 401);
  if (kind === "compensation" && (access.permissions.has("employment.compensation.manage") || access.permissions.has("hr.manage"))) {
    const { data, error } = await supabase.from("employment_compensation_items").delete().eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id").maybeSingle();
    return error || !data ? fail(error?.message || "Only draft compensation items can be deleted.",409) : NextResponse.json({ deleted: true });
  }
  if (kind === "commission" && access.permissions.has("employment.commission.manage")) {
    const { data, error } = await supabase.from("employment_commission_entries").delete().eq("id",id).eq("workspace_id",access.workspaceId).eq("status","pending").select("id").maybeSingle();
    return error || !data ? fail(error?.message || "Only pending commissions can be deleted.",409) : NextResponse.json({ deleted: true });
  }
  if (kind === "commission_rule" && access.permissions.has("employment.commission.manage")) {
    const { data, error } = await supabase.from("employment_commission_rules").delete().eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id").maybeSingle();
    return error || !data ? fail(error?.message || "Only draft commission rules can be deleted.",409) : NextResponse.json({ deleted: true });
  }
  if (kind === "deliverable" && (access.permissions.has("employment.deliverable.manage") || access.permissions.has("hr.manage"))) {
    const { data, error } = await supabase.from("employment_deliverables").delete().eq("id",id).eq("workspace_id",access.workspaceId).eq("status","not_started").select("id,task_id").maybeSingle();
    if (error || !data) return fail(error?.message || "Only unstarted deliverables can be removed. Preserve submitted or accepted history.",409);
    if (data.task_id) await supabase.from("tasks").delete().eq("id",data.task_id).eq("employment_deliverable_id",id);
    return NextResponse.json({ deleted: true });
  }
  if (kind === "amendment" && (access.permissions.has("employment.contract.manage") || access.permissions.has("hr.manage"))) {
    const { data, error } = await supabase.from("employment_contract_amendments").delete().eq("id",id).eq("workspace_id",access.workspaceId).eq("status","draft").select("id").maybeSingle();
    return error || !data ? fail(error?.message || "Only draft amendments can be deleted.",409) : NextResponse.json({ deleted: true });
  }
  if (kind === "review" && (access.permissions.has("employment.performance.manage") || access.permissions.has("kpi.review"))) {
    const { data, error } = await supabase.rpc("delete_employment_performance_review", { p_review_id:id });
    return error || !data ? fail(error?.message || "Only draft reviews can be deleted.", error?.code === "42501" ? 403 : 409) : NextResponse.json({ deleted: true });
  }
  return fail("Delete access is not available for this record.",403);
}
