import type { LetterRecord } from "@/lib/letters/types";
import { sanitizeLetterHtml } from "@/lib/letters/sanitize";
import { generateLetterPdf } from "@/lib/letters/pdf";
import { generateLetterDocx } from "@/lib/letters/docx";

export type EmploymentAgreement = {
  id: string;
  workspace_id: string;
  employee_id: string;
  contract_number: string;
  title: string;
  starts_on: string;
  ends_on: string | null;
  salary_amount: number | string | null;
  currency_code: string;
  workflow_status: string;
  contract_date: string;
  employment_type: string;
  duration_type?: string;
  compensation_model?: string;
  work_arrangement: string;
  work_location: string | null;
  weekly_hours: number | string;
  probation_starts_on: string | null;
  probation_ends_on: string | null;
  scope_of_work: string | null;
  responsibilities: string | null;
  benefits: unknown;
  special_terms: string | null;
  notice_period_days: number | null;
  payment_frequency: string;
  payment_terms?: string | null;
  confidentiality_terms?: string | null;
  intellectual_property_terms?: string | null;
  termination_conditions?: string | null;
  renewal_terms?: string | null;
  signatory_employee_id: string | null;
  generated_pdf_path: string | null;
  generated_docx_path: string | null;
  signed_document_path: string | null;
};

export type EmploymentPerson = {
  id: string;
  employee_number: string;
  first_name: string;
  last_name: string;
  work_email?: string | null;
  hire_date?: string | null;
  employment_status?: string;
  department_name?: string | null;
  position_title?: string | null;
};

export type EmploymentExecutionRecord = {
  employeeName: string;
  employeeEmail: string;
  employeeSignedAt: string;
  employeeDocumentHash: string;
  companyAction: "sign" | "approve";
  companySignerName: string;
  companySignerTitle: string;
  companySignedAt: string;
};

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function section(title: string, text: string | null | undefined) {
  const value = text?.trim();
  return value ? `<h3>${escapeHtml(title)}</h3><p>${escapeHtml(value).replaceAll("\n", "<br>")}</p>` : "";
}

function ethiopianTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-ET", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Addis_Ababa" }).format(new Date(value));
}

function executionSection(record: EmploymentExecutionRecord) {
  const action = record.companyAction === "sign" ? "Electronically signed" : "Electronically approved";
  return `<hr/><h2>Execution record</h2><p><strong>Employee acceptance</strong><br/>${escapeHtml(record.employeeName)} (${escapeHtml(record.employeeEmail)})<br/>Accepted using a single-use secure email link on ${escapeHtml(ethiopianTimestamp(record.employeeSignedAt))} East Africa Time.</p><p><strong>Betanor company execution</strong><br/>${escapeHtml(action)} by ${escapeHtml(record.companySignerName)}, ${escapeHtml(record.companySignerTitle)}<br/>${escapeHtml(ethiopianTimestamp(record.companySignedAt))} East Africa Time.</p><p>Employee-reviewed document SHA-256: ${escapeHtml(record.employeeDocumentHash)}.<br/>The final executed PDF SHA-256 is preserved in the Betanor agreement register. This record documents electronic acceptance and is not a certified digital signature.</p>`;
}

export function employmentAgreementLetter(agreement: EmploymentAgreement, employee: EmploymentPerson, workspace: { id: string; name: string; legal_name?: string | null; registered_address?: string | null; tin?: string | null; vat_registration_number?: string | null; timezone?: string | null }, signatory?: EmploymentPerson | null, execution?: EmploymentExecutionRecord): LetterRecord {
  const employeeName = `${employee.first_name} ${employee.last_name}`.trim();
  const benefits = Array.isArray(agreement.benefits) ? agreement.benefits.filter((value): value is string => typeof value === "string" && Boolean(value.trim())) : [];
  const benefitsHtml = benefits.length ? `<h3>Benefits and allowances</h3><ul>${benefits.map((benefit) => `<li>${escapeHtml(benefit)}</li>`).join("")}</ul>` : "";
  const salaryText = agreement.salary_amount === null ? "Compensation is governed by the approved compensation schedule attached to this agreement." : `${agreement.currency_code} ${Number(agreement.salary_amount).toLocaleString("en-ET", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${agreement.payment_frequency})`;
  const body = [
    `<p>This employment agreement records the terms of employment between ${escapeHtml(workspace.legal_name || workspace.name)} and ${escapeHtml(employeeName)}.</p>`,
    section("Position and employment", [employee.position_title, employee.department_name, agreement.employment_type.replaceAll("_", " ")].filter(Boolean).join(" · ")),
    section("Term and schedule", `Start date: ${agreement.starts_on}${agreement.ends_on ? `; end date: ${agreement.ends_on}` : "; no fixed end date recorded"}. Work arrangement: ${agreement.work_arrangement}. Work location: ${agreement.work_location || "as assigned by Betanor"}. Weekly hours: ${Number(agreement.weekly_hours)}.`),
    agreement.probation_ends_on ? section("Probation", `Probation period recorded through ${agreement.probation_ends_on}.`) : "",
    section("Compensation", salaryText),
    benefitsHtml,
    section("Scope of work", agreement.scope_of_work),
    section("Responsibilities", agreement.responsibilities),
    section("Payment terms", agreement.payment_terms),
    section("Confidentiality", agreement.confidentiality_terms || "The parties will protect confidential business, employee, and customer information in accordance with company policy and applicable law."),
    section("Intellectual property", agreement.intellectual_property_terms || "Work product created within the scope of this engagement is governed by the approved agreement and applicable law."),
    section("Termination", agreement.termination_conditions),
    section("Renewal", agreement.renewal_terms),
    agreement.notice_period_days !== null ? section("Notice period", `${agreement.notice_period_days} calendar days, subject to the applicable agreement and law.`) : "",
    section("Additional terms", agreement.special_terms),
    `<p>The employee and Betanor confirm that they have reviewed the agreement and will follow the approved terms and applicable Ethiopian law.</p>`,
    execution ? executionSection(execution) : "",
  ].filter(Boolean).join("");
  const base = {
    id: agreement.id, workspace_id: agreement.workspace_id, reference_number: agreement.contract_number,
    letter_date: agreement.contract_date, letter_type: "Employment Letter", department_id: null,
    prepared_by: null, approved_by: null,
    recipient_name: employeeName, recipient_title: employee.position_title ?? null,
    recipient_organization: workspace.legal_name || workspace.name, recipient_address: workspace.registered_address ?? null,
    recipient_email: employee.work_email ?? null, cc: null,
    subject: agreement.title, salutation: `Dear ${employeeName},`, body_html: sanitizeLetterHtml(body), closing: "Sincerely,",
    signatory: execution?.companySignerName || (signatory ? `${signatory.first_name} ${signatory.last_name}`.trim() : "Authorized Signatory"),
    signatory_title: execution?.companySignerTitle || signatory?.position_title || "Authorized Signatory", signature_image_data_url: null, stamp_image_data_url: null,
    signed_by: null, signed_at: null, internal_notes: null, tags: ["employment", agreement.employment_type],
    customer_id: null, employee_id: employee.id, tender_id: null, project_id: null, contract_id: null, quotation_id: null,
    rfq_id: null, source_letter_id: null, related_type: null, status: "PUBLISHED" as const,
    published_at: null, published_by: null, submitted_at: null, submitted_by: null,
    final_pdf_path: null, final_pdf_hash: null, archived_at: null, archived_by: null,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
  return base as unknown as LetterRecord;
}

export function generateEmploymentAgreementPdf(agreement: EmploymentAgreement, employee: EmploymentPerson, workspace: Parameters<typeof employmentAgreementLetter>[2], signatory?: EmploymentPerson | null, execution?: EmploymentExecutionRecord) {
  const letter = employmentAgreementLetter(agreement, employee, workspace, signatory, execution);
  return generateLetterPdf(letter, workspace);
}

export function generateEmploymentAgreementDocx(agreement: EmploymentAgreement, employee: EmploymentPerson, workspace: Parameters<typeof employmentAgreementLetter>[2], signatory?: EmploymentPerson | null) {
  const letter = employmentAgreementLetter(agreement, employee, workspace, signatory);
  return generateLetterDocx(letter, workspace);
}

export function employmentContractPayload(body: Record<string, unknown>) {
  const text = (key: string, max = 8000) => typeof body[key] === "string" ? String(body[key]).trim().slice(0, max) : "";
  const benefits = Array.isArray(body.benefits) ? body.benefits.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 200)).filter(Boolean).slice(0, 30) : [];
  const weeklyHours = Number(body.weekly_hours);
  const salary = body.salary_amount === "" || body.salary_amount == null ? null : Number(body.salary_amount);
  const allowedEmploymentTypes = new Set(["full_time","part_time","permanent","fixed_term","temporary","probationary","consultancy","freelance","commission_based","deliverable_based","project_based","internship","retainer","independent_contractor","service_agreement"]);
  const allowedDurations = new Set(["permanent","fixed_term","temporary","project_based","deliverable_based","internship","consultancy","freelance","retainer","service_agreement"]);
  const allowedCompensation = new Set(["fixed_monthly","hourly","daily","weekly","commission_only","base_plus_commission","performance_bonus","deliverable_based","project_based","retainer","mixed"]);
  const employmentType = text("employment_type", 40) || "full_time";
  const durationType = text("duration_type", 40) || "permanent";
  const compensationModel = text("compensation_model", 40) || "fixed_monthly";
  return {
    title: text("title", 180), starts_on: text("starts_on", 10), ends_on: text("ends_on", 10),
    salary_amount: Number.isFinite(salary) && salary !== null && salary >= 0 ? String(salary) : "",
    currency_code: text("currency_code", 3) || "ETB", employment_type: allowedEmploymentTypes.has(employmentType) ? employmentType : "full_time",
    duration_type: allowedDurations.has(durationType) ? durationType : "permanent",
    compensation_model: allowedCompensation.has(compensationModel) ? compensationModel : "fixed_monthly",
    work_arrangement: text("work_arrangement", 20) || "onsite", work_location: text("work_location", 200),
    weekly_hours: Number.isFinite(weeklyHours) && weeklyHours > 0 && weeklyHours <= 48 ? String(weeklyHours) : "40",
    probation_starts_on: text("probation_starts_on", 10), probation_ends_on: text("probation_ends_on", 10),
    scope_of_work: text("scope_of_work"), responsibilities: text("responsibilities"), benefits,
    special_terms: text("special_terms"), notice_period_days: text("notice_period_days", 3),
    payment_frequency: text("payment_frequency", 20) || "monthly", signatory_employee_id: text("signatory_employee_id", 36),
    contract_date: text("contract_date", 10), pension_eligible: body.pension_eligible !== false,
    payment_terms: text("payment_terms", 4000), confidentiality_terms: text("confidentiality_terms", 4000),
    intellectual_property_terms: text("intellectual_property_terms", 4000), termination_conditions: text("termination_conditions", 4000), renewal_terms: text("renewal_terms", 4000),
  };
}
