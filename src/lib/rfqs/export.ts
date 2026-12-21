import type { LetterRecord } from "@/lib/letters/types";

export type RfqExportItem = { id?: string; line_number?: number; description: string; quantity: number | string; unit: string | null; unit_price: number | string; specifications?: Record<string, unknown> | null; created_at?: string };

export type RfqExportRecord = {
  id: string;
  reference: string;
  requester_name: string;
  requester_email: string | null;
  requester_phone: string | null;
  organization: string | null;
  request_type: string | null;
  requirements: string | null;
  timeline: string | null;
  currency_code: string;
  created_at: string;
  items: RfqExportItem[];
};

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function bodyParagraph(label: string, value: string) {
  return `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value).replace(/\r?\n/g, "<br/>")}</p>`;
}

export function createRfqLetter(rfq: RfqExportRecord, workspace: { name?: string | null; legal_name?: string | null }): LetterRecord {
  const organization = workspace.legal_name || workspace.name || "Betanor General Trading P.L.C.";
  const details = [
    `<p>This document records request ${escapeHtml(rfq.reference)} for quotation. The item schedule is attached as a separate numbered section.</p>`,
    rfq.request_type ? bodyParagraph("Request type", rfq.request_type) : "",
    rfq.requirements ? bodyParagraph("Requirements", rfq.requirements) : "",
    rfq.timeline ? bodyParagraph("Required timeline", rfq.timeline) : "",
    rfq.requester_email ? bodyParagraph("Requester email", rfq.requester_email) : "",
    rfq.requester_phone ? bodyParagraph("Requester phone", rfq.requester_phone) : "",
  ].filter(Boolean).join("");
  const letterDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(rfq.created_at));
  return {
    id: rfq.id,
    workspace_id: "",
    reference_number: rfq.reference,
    letter_date: letterDate,
    letter_type: "Request for Quotation",
    department_id: null,
    prepared_by: rfq.requester_name,
    approved_by: null,
    recipient_name: null,
    recipient_title: null,
    recipient_organization: organization,
    recipient_address: null,
    recipient_email: null,
    cc: null,
    subject: `Request for Quotation${rfq.request_type ? ` — ${rfq.request_type}` : ""}`,
    salutation: "Dear Betanor Team,",
    body_html: details,
    closing: "Sincerely,",
    signatory: rfq.requester_name,
    signatory_title: rfq.organization,
    signature_image_data_url: null,
    stamp_image_data_url: null,
    signed_by: null,
    signed_at: null,
    internal_notes: null,
    tags: [],
    customer_id: null,
    employee_id: null,
    tender_id: null,
    project_id: null,
    contract_id: null,
    quotation_id: null,
    rfq_id: rfq.id,
    source_letter_id: null,
    related_type: null,
    status: "DRAFT",
    published_at: null,
    published_by: null,
    submitted_at: null,
    submitted_by: null,
    final_pdf_path: null,
    final_pdf_hash: null,
    archived_at: null,
    archived_by: null,
    created_at: rfq.created_at,
    updated_at: rfq.created_at,
  };
}

export function itemNotes(item: RfqExportItem) {
  return String(item.specifications?.notes ?? "").trim();
}
