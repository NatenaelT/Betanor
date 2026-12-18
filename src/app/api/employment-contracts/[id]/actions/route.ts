import { NextResponse } from "next/server";

import { generateEmploymentAgreementDocx, generateEmploymentAgreementPdf, type EmploymentAgreement, type EmploymentPerson } from "@/lib/employment/contracts";
import { canManageEmployment, employmentContext, getEmploymentAgreement, parseJsonObject } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const bucket = "betanor-employment-contracts";
function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return fail("Please sign in to manage employment agreements.", 401);
  const body = parseJsonObject(await request.json().catch(() => ({})));
  const action = typeof body.action === "string" ? body.action : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 3000) : "";
  if (action === "publish") {
    if (!access.permissions.has("employment.contract.publish")) return fail("Publish permission is required.", 403);
    const { data: detail, error: detailError } = await getEmploymentAgreement(supabase, id);
    if (detailError || !detail?.agreement || !detail.employee) return fail(detailError?.message || "Agreement not found.", 404);
    const agreement = detail.agreement as unknown as EmploymentAgreement;
    const employee = detail.employee as unknown as EmploymentPerson;
    const signer = agreement.signatory_employee_id
      ? await supabase.from("employees").select("id,first_name,last_name,employee_number,positions(title)").eq("id", agreement.signatory_employee_id).maybeSingle()
      : { data: null };
    const signatory = signer.data ? { ...signer.data, position_title: Array.isArray(signer.data.positions) ? signer.data.positions[0]?.title : (signer.data.positions as { title?: string } | null)?.title } as EmploymentPerson : null;
    const workspace = access.workspace ?? { id: access.workspaceId, name: "Betanor", legal_name: null, registered_address: null, tin: null, vat_registration_number: null, timezone: "Africa/Addis_Ababa" };
    let pdf: Buffer | Uint8Array;
    let docx: Buffer | Uint8Array;
    try {
      pdf = generateEmploymentAgreementPdf(agreement, employee, workspace, signatory);
      docx = generateEmploymentAgreementDocx(agreement, employee, workspace, signatory);
    } catch (caught) {
      return fail(caught instanceof Error ? caught.message : "Could not generate the agreement documents.", 500);
    }
    const prefix = `${access.workspaceId}/${id}`;
    const pdfPath = `${prefix}/${agreement.contract_number.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
    const docxPath = `${prefix}/${agreement.contract_number.replace(/[^A-Za-z0-9_-]/g, "_")}.docx`;
    const [pdfUpload, docxUpload] = await Promise.all([
      supabase.storage.from(bucket).upload(pdfPath, pdf, { contentType: "application/pdf", upsert: true }),
      supabase.storage.from(bucket).upload(docxPath, docx, { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: true }),
    ]);
    if (pdfUpload.error || docxUpload.error) return fail(pdfUpload.error?.message || docxUpload.error?.message || "The agreement documents could not be saved.", 400);
    const { data, error } = await supabase.rpc("publish_employment_contract", { p_contract_id: id, p_pdf_path: pdfPath, p_docx_path: docxPath });
    if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
    return NextResponse.json({ agreement: data });
  }
  if (action === "sign") {
    const signedPath = typeof body.signedDocumentPath === "string" ? body.signedDocumentPath : null;
    const { data, error } = await supabase.rpc("record_employment_contract_signature", { p_contract_id: id, p_signature_note: reason, p_signed_document_path: signedPath });
    if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
    return NextResponse.json({ agreement: data });
  }
  const permissionByAction: Record<string, boolean> = {
    submit: canManageEmployment(access),
    approve: access.permissions.has("employment.contract.approve"),
    activate: canManageEmployment(access),
    suspend: access.permissions.has("employment.contract.archive") || access.permissions.has("hr.manage"),
    complete: access.permissions.has("employment.contract.archive") || access.permissions.has("hr.manage"),
    renew: canManageEmployment(access),
    terminate: access.permissions.has("employment.contract.archive") || access.permissions.has("hr.manage"),
    archive: access.permissions.has("employment.contract.archive"),
  };
  if (!permissionByAction[action]) return fail("You do not have permission to perform this agreement action.", 403);
  const { data, error } = await supabase.rpc("transition_employment_contract", { p_contract_id: id, p_action: action, p_reason: reason || null });
  if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
  return NextResponse.json({ agreement: data });
}
