import { NextResponse } from "next/server";

import { employmentContractPayload } from "@/lib/employment/contracts";
import { canManageEmployment, canReadEmployment, employmentContext, getEmploymentAgreement, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canReadEmployment(access)) return fail("Employment agreement access is required.", 403);
  const { data: detail, error } = await getEmploymentAgreement(supabase, id);
  if (error || !detail?.agreement) return fail(error?.message || "Employment agreement not found.", error?.code === "42501" ? 403 : 404);
  const canSeeHistory = canManageEmployment(access) || access.permissions.has("employment.contract.read_all") || access.permissions.has("hr.read");
  const [versions, amendments, compensation, commissions, commissionRules, deliverables, reviews] = await Promise.all([
    supabase.from("employment_contract_versions").select("id,version_number,event_type,content_hash,actor_id,created_at").eq("contract_id", id).order("version_number", { ascending: false }).limit(30),
    supabase.rpc("get_employment_amendments", { p_contract_id: id }),
    supabase.from("employment_compensation_items").select("id,component_code,label,amount,currency_code,frequency,effective_from,effective_to,taxable,pensionable,status,approved_at,notes").eq("contract_id", id).order("effective_from", { ascending: false }).limit(30),
    supabase.from("employment_commission_entries").select("id,source_reference,description,basis_amount,amount,currency_code,earned_on,status,approved_at,paid_at,related_contract_id,related_project_id").eq("contract_id", id).order("earned_on", { ascending: false }).limit(30),
    supabase.from("employment_commission_rules").select("id,name,basis,rate,currency_code,effective_from,effective_to,payment_schedule,minimum_basis_amount,maximum_amount,status").eq("contract_id",id).order("effective_from",{ascending:false}).limit(20),
    supabase.from("employment_deliverables").select("id,title,description,expected_output,acceptance_criteria,starts_on,due_on,status,weight,payment_amount,completion_percentage,evidence_notes,project_id,task_id,kpi_id,completed_at,accepted_at,submitted_at").eq("contract_id", id).order("due_on", { ascending: true }).limit(50),
    supabase.from("employment_performance_reviews").select("id,period_start,period_end,status,weighted_score,summary,next_review_on,approved_at,acknowledged_at").eq("contract_id", id).order("period_end", { ascending: false }).limit(20),
  ]);
  const [employees, templateRows, clauseTemplateRows, actorEmployee, kpiRows, signingStatus, actorProfile] = await Promise.all([
    canManageEmployment(access) ? supabase.from("employees").select("id,first_name,last_name,employee_number,position_id,positions(title)").eq("workspace_id", access.workspaceId).eq("employment_status", "active").order("first_name").limit(300) : Promise.resolve({ data: [] as never[] }),
    canManageEmployment(access) ? supabase.from("employment_contract_templates").select("id,name,employment_type,department_id,position_id,clauses,fields").eq("workspace_id", access.workspaceId).eq("is_active", true).order("name").limit(100) : Promise.resolve({ data: [] as never[] }),
    canManageEmployment(access) ? supabase.from("employment_clause_templates").select("id,field_key,name,content,is_active,updated_at").eq("workspace_id", access.workspaceId).eq("is_active", true).order("field_key").order("name").limit(500) : Promise.resolve({ data: [] as never[] }),
    access.userId ? supabase.from("employees").select("id").eq("profile_id", access.userId).maybeSingle() : Promise.resolve({ data: null }),
    access.permissions.has("kpi.read_self") || access.permissions.has("kpi.read_team") || access.permissions.has("kpi.review") || access.permissions.has("employment.performance.manage")
      ? supabase.from("kpis").select("id,name,unit,target_value,current_value,period_start,period_end,owner_id,department_id").eq("workspace_id", access.workspaceId).order("name").limit(100)
      : Promise.resolve({ data: [] as never[] }),
    supabase.rpc("get_employment_contract_signing_status", { p_contract_id: id }),
    access.userId ? supabase.from("profiles").select("full_name").eq("id", access.userId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const reviewIds = (reviews.data ?? []).map((review) => review.id);
  const { data: reviewItems } = reviewIds.length
    ? await supabase.from("employment_performance_review_items").select("id,review_id,kpi_id,deliverable_id,criterion,measurement_method,baseline_value,target_value,actual_value,weight,score,measurement_frequency,data_source,evidence,reviewer_comment").in("review_id",reviewIds).order("created_at",{ascending:true})
    : { data: [] as never[] };
  return NextResponse.json({
    ...detail,
    versions: versions.data ?? [], amendments: amendments.data ?? [], compensation: compensation.data ?? [],
    commissions: commissions.data ?? [], commissionRules:commissionRules.data??[], deliverables: deliverables.data ?? [], reviews: (reviews.data ?? []).map((review) => ({ ...review, items: (reviewItems ?? []).filter((item) => item.review_id === review.id) })),
    employees: employees.data ?? [], templates: templateRows.data ?? [], clauseTemplates: clauseTemplateRows.data ?? [], kpis: kpiRows.data ?? [],
    signingRequest: signingStatus.data ?? { status: "not_sent" }, currentActorName: actorProfile.data?.full_name ?? "",
    canManageTemplates: access.permissions.has("employment.template.manage"),
    canManage: canManageEmployment(access), canSeeHistory,
    isOwner: actorEmployee.data?.id === detail.employee?.id,
    permissions: { approve: access.permissions.has("employment.contract.approve"), publish: access.permissions.has("employment.contract.publish"), sign: access.permissions.has("employment.contract.sign"), inviteSignature: access.permissions.has("employment.contract.publish") && access.permissions.has("email.send"), finalizeSign: access.permissions.has("employment.contract.sign"), finalizeApprove: access.permissions.has("employment.contract.approve"), archive: access.permissions.has("employment.contract.archive"), compensation: access.permissions.has("employment.compensation.manage") || access.permissions.has("hr.manage"), compensationRead: access.permissions.has("employment.compensation.read") || access.permissions.has("employment.compensation.manage") || access.permissions.has("payroll.manage") || access.permissions.has("hr.manage") || actorEmployee.data?.id === detail.employee?.id, commission: access.permissions.has("employment.commission.manage"), deliverables: access.permissions.has("employment.deliverable.manage") || access.permissions.has("hr.manage"), performance: access.permissions.has("employment.performance.manage") || access.permissions.has("kpi.review") },
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canManageEmployment(access)) return fail("Draft agreement management access is required.", 403);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const payload = employmentContractPayload(body);
  if (payload.title.length < 2) return fail("Agreement title is required.", 422);
  if (payload.ends_on && payload.starts_on && payload.ends_on < payload.starts_on) return fail("The end date must be on or after the start date.", 422);
  const { data, error } = await supabase.rpc("save_employment_contract_draft", { p_contract_id: id, p_payload: payload });
  if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
  return NextResponse.json({ agreement: data });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !canManageEmployment(access)) return fail("Draft agreement management access is required.", 403);
  const { data, error } = await supabase.rpc("delete_employment_contract_draft", { p_contract_id: id });
  if (error || !data) return fail(error?.message || "Draft agreement could not be deleted.", error?.code === "42501" ? 403 : 400);
  return NextResponse.json({ deleted: true });
}
