import { NextResponse } from "next/server";

import { generateEmploymentAgreementDocx, generateEmploymentAgreementPdf, type EmploymentAgreement, type EmploymentPerson } from "@/lib/employment/contracts";
import { canReadEmployment, employmentContext, getEmploymentAgreement } from "@/lib/employment/server";

export const dynamic = "force-dynamic";
const bucket = "betanor-employment-contracts";

function fail(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  if (!["pdf", "docx", "signed"].includes(format)) return fail("Choose PDF or Word format.", 404);
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || (!canReadEmployment(access) && !access.permissions.has("employment.contract.sign"))) return fail("Employment agreement access is required.", 403);
  const { data: detail, error } = await getEmploymentAgreement(supabase, id);
  if (error || !detail?.agreement || !detail.employee) return fail(error?.message || "Employment agreement not found.", error?.code === "42501" ? 403 : 404);
  const agreement = detail.agreement as unknown as EmploymentAgreement;
  const employee = detail.employee as unknown as EmploymentPerson;
  const { data: actorEmployee } = access.userId ? await supabase.from("employees").select("id").eq("profile_id", access.userId).maybeSingle() : { data: null };
  const canReadCompensation = actorEmployee?.id === employee.id
    || actorEmployee?.id === agreement.signatory_employee_id
    || access.permissions.has("employment.compensation.read")
    || access.permissions.has("employment.compensation.manage")
    || access.permissions.has("payroll.manage")
    || access.permissions.has("hr.manage");
  if (!canReadCompensation) return fail("Compensation permission is required to download an agreement containing salary terms.", 403);
  const storedPath = format === "signed" ? agreement.signed_document_path
    : format === "pdf" && agreement.signed_document_path ? agreement.signed_document_path
      : format === "pdf" ? agreement.generated_pdf_path : agreement.generated_docx_path;
  if (format === "signed" && !storedPath) return fail("No signed agreement copy is available.", 404);
  if (storedPath) {
    const { data, error: storageError } = await supabase.storage.from(bucket).download(storedPath);
    if (storageError || !data) return fail("The preserved agreement file could not be downloaded.", 404);
    const bytes = await data.arrayBuffer();
    const extension = format === "docx" ? "docx" : "pdf";
    return new Response(bytes, { headers: {
      "Content-Type": format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf",
      "Content-Disposition": `attachment; filename="${agreement.contract_number.replace(/[^A-Za-z0-9_-]/g, "_")}.${extension}"`,
      "Cache-Control": "private, no-store",
    } });
  }
  const signer = agreement.signatory_employee_id
    ? await supabase.from("employees").select("id,first_name,last_name,employee_number,positions(title)").eq("id", agreement.signatory_employee_id).maybeSingle()
    : { data: null };
  const signatory = signer.data ? { ...signer.data, position_title: Array.isArray(signer.data.positions) ? signer.data.positions[0]?.title : (signer.data.positions as { title?: string } | null)?.title } as EmploymentPerson : null;
  const workspace = access.workspace ?? { id: access.workspaceId, name: "Betanor", legal_name: null, registered_address: null, tin: null, vat_registration_number: null, timezone: "Africa/Addis_Ababa" };
  try {
    if (format === "signed") return fail("No signed agreement copy is available.", 404);
    const document = format === "pdf"
      ? generateEmploymentAgreementPdf(agreement, employee, workspace, signatory)
      : generateEmploymentAgreementDocx(agreement, employee, workspace, signatory);
    return new Response(document as unknown as BodyInit, { headers: {
      "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${agreement.contract_number.replace(/[^A-Za-z0-9_-]/g, "_")}.${format}"`,
      "Cache-Control": "private, no-store",
    } });
  } catch (caught) {
    return fail(caught instanceof Error ? caught.message : "Could not create the agreement file.", 500);
  }
}
