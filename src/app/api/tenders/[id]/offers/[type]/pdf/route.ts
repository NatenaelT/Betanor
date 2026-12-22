import { NextResponse } from "next/server";
import { generateLetterPdf } from "@/lib/letters/pdf";
import type { LetterRecord } from "@/lib/letters/types";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function paragraphs(value: string) {
  return value.split(/\n\s*\n/).map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`).join("");
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; type: string }> }) {
  const { id, type: rawType } = await params;
  const type = rawType.toUpperCase();
  if (type !== "TECHNICAL" && type !== "FINANCIAL") return NextResponse.json({ error: "Offer type is invalid." }, { status: 404 });

  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) {
    return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  }
  if (type === "FINANCIAL" && !access.permissions.has("tender.view_financial_offer")) return NextResponse.json({ error: "Financial offer access is required." }, { status: 403 });

  const [{ data: tender }, { data: offer }] = await Promise.all([
    supabase.from("tenders").select("id,reference_number,title").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle(),
    supabase.from("tender_offers").select("title,version,content").eq("tender_id", id).eq("offer_type", type).maybeSingle(),
  ]);
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  if (!offer) return NextResponse.json({ error: "Save the offer before exporting it." }, { status: 404 });

  const content = offer.content && typeof offer.content === "object" && !Array.isArray(offer.content) ? offer.content as Record<string, unknown> : {};
  let body: string;
  if (type === "TECHNICAL") {
    body = `Tender: ${tender.title}\nReference: ${tender.reference_number}\nOffer version: ${offer.version}\n\n${String(content.body ?? "")}`;
  } else {
    const items = Array.isArray(content.items) ? content.items : [];
    const currency = typeof content.currency === "string" ? content.currency : "ETB";
    const lines = items.map((raw, index) => {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const quantity = Number(item.quantity || 0);
      const unitPrice = Number(item.unit_price || 0);
      const taxRate = Number(item.tax_rate || 0);
      return `${index + 1}. ${String(item.description || "")} — ${quantity} ${String(item.unit || "")} × ${currency} ${unitPrice.toLocaleString("en-ET", { minimumFractionDigits: 2 })} | Tax ${taxRate}% | Line total ${currency} ${(quantity * unitPrice * (1 + taxRate / 100)).toLocaleString("en-ET", { minimumFractionDigits: 2 })}`;
    });
    const subtotal = items.reduce((sum, raw) => {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      return sum + Number(item.quantity || 0) * Number(item.unit_price || 0);
    }, 0);
    const tax = items.reduce((sum, raw) => {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      return sum + Number(item.quantity || 0) * Number(item.unit_price || 0) * Number(item.tax_rate || 0) / 100;
    }, 0);
    const margin = Number(content.profit_margin || 0);
    body = `Tender: ${tender.title}\nReference: ${tender.reference_number}\nOffer version: ${offer.version}\n\n${lines.join("\n")}\n\nSubtotal: ${currency} ${subtotal.toLocaleString("en-ET", { minimumFractionDigits: 2 })}\nTax: ${currency} ${tax.toLocaleString("en-ET", { minimumFractionDigits: 2 })}\nProfit margin: ${margin}%\nTotal including margin: ${currency} ${(subtotal + tax + subtotal * margin / 100).toLocaleString("en-ET", { minimumFractionDigits: 2 })}\n\n${String(content.notes || "")}`;
  }

  const now = new Date().toISOString();
  const reference = tender.reference_number || `TENDER-${tender.id.slice(0, 8)}`;
  const printable = {
    id: offer.version.toString(), workspace_id: access.workspaceId, reference_number: reference,
    letter_date: now.slice(0, 10), letter_type: type === "TECHNICAL" ? "Technical Proposal" : "Financial Proposal",
    department_id: null, prepared_by: access.userId || "", approved_by: null,
    recipient_name: null, recipient_title: null, recipient_organization: "Betanor Tender Preparation",
    recipient_address: null, recipient_email: null, cc: null, subject: `${offer.title} · Working Copy`,
    salutation: `Tender: ${tender.title} · Reference: ${reference} · Version ${offer.version}`,
    body_html: paragraphs(body), closing: "Confidential internal working document. Not an issued or signed company letter.",
    signatory: "", signatory_title: null, signature_image_data_url: null, stamp_image_data_url: null,
    signed_by: null, signed_at: null, internal_notes: null, tags: [], customer_id: null, employee_id: null,
    tender_id: tender.id, project_id: null, contract_id: null, quotation_id: null, rfq_id: null,
    source_letter_id: null, related_type: null, status: "DRAFT", published_at: null, published_by: null,
    submitted_at: null, submitted_by: null, final_pdf_path: null, final_pdf_hash: null, archived_at: null,
    archived_by: null, created_at: now, updated_at: now,
  } satisfies LetterRecord;
  const pdf = generateLetterPdf(printable, access.workspace ?? { name: "Betanor" });
  const filename = `${reference.replace(/[^A-Za-z0-9-_]/g, "_")}-${type.toLowerCase()}-offer-v${offer.version}.pdf`;
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
}
