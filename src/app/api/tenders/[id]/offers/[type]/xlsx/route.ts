import * as XLSX from "xlsx";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; type: string }> }) {
  const { id, type: rawType } = await params;
  const type = rawType.toUpperCase();
  if (type !== "TECHNICAL" && type !== "FINANCIAL") return NextResponse.json({ error: "Offer type is invalid." }, { status: 404 });
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.permissions.has("tender.read") && !access.permissions.has("tender.view_all")) return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  if (type === "FINANCIAL" && !access.permissions.has("tender.view_financial_offer")) return NextResponse.json({ error: "Financial offer access is required." }, { status: 403 });
  const { data: tender } = await supabase.from("tenders").select("id,reference_number,title").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const { data: offer } = await supabase.from("tender_offers").select("title,version,content").eq("tender_id", id).eq("offer_type", type).maybeSingle();
  if (!offer) return NextResponse.json({ error: "Save the offer before exporting it." }, { status: 404 });
  const content = offer.content && typeof offer.content === "object" && !Array.isArray(offer.content) ? offer.content as Record<string, unknown> : {};
  const rows = type === "FINANCIAL" && Array.isArray(content.items)
    ? [["No.", "Description", "Quantity", "Unit", "Unit price", "Tax %", "Line total"], ...content.items.map((item, index) => {
      const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
      const quantity = Number(row.quantity || 0); const price = Number(row.unit_price || 0); const tax = Number(row.tax_rate || 0);
      return [index + 1, String(row.description || ""), quantity, String(row.unit || ""), price, tax, quantity * price * (1 + tax / 100)];
    })]
    : [["Tender reference", tender.reference_number], ["Tender", tender.title], ["Offer", offer.title], ["Version", offer.version], ["Content", String(content.body || "")]];
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, type === "FINANCIAL" ? "Financial offer" : "Technical offer");
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
  return new NextResponse(new Uint8Array(output), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${tender.reference_number.replace(/[^A-Za-z0-9-_]/g, "_")}-${type.toLowerCase()}-offer-v${offer.version}.xlsx"`, "Cache-Control": "private, no-store" } });
}
