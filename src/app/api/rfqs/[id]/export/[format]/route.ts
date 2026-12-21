import { NextResponse } from "next/server";
import * as XLSX from "xlsx";

import { generateLetterDocx } from "@/lib/letters/docx";
import { generateLetterPdf } from "@/lib/letters/pdf";
import { createRfqLetter, type RfqExportItem, type RfqExportRecord } from "@/lib/rfqs/export";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

function safeFilename(reference: string, extension: string) {
  return `${reference.replace(/[^A-Za-z0-9._-]/g, "_")}.${extension}`;
}

async function readRfq(id: string) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.hasStaffRole || !access.workspaceId) return { error: NextResponse.json({ error: "Authentication is required." }, { status: 401 }) };
  if (!access.permissions.has("rfq.read") && !access.permissions.has("rfq.write")) return { error: NextResponse.json({ error: "RFQ read permission is required." }, { status: 403 }) };
  const { data, error } = await supabase.from("rfq_requests")
    .select("id,reference,requester_name,requester_email,requester_phone,organization,request_type,requirements,timeline,currency_code,created_at")
    .eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (error) return { error: NextResponse.json({ error: "Could not load this RFQ." }, { status: 500 }) };
  if (!data) return { error: NextResponse.json({ error: "RFQ not found." }, { status: 404 }) };
  const { data: itemData, error: itemError } = await supabase.from("rfq_items")
    .select("id,line_number,description,quantity,unit,unit_price,specifications,created_at")
    .eq("rfq_id", id).order("line_number", { ascending: true }).order("created_at", { ascending: true });
  if (itemError) return { error: NextResponse.json({ error: "Could not load the RFQ item schedule." }, { status: 500 }) };
  const rfq = { ...data, items: (itemData ?? []) as RfqExportItem[] } as RfqExportRecord;
  return { supabase, access, rfq };
}

function createWorkbook(rfq: RfqExportRecord) {
  const workbook = XLSX.utils.book_new();
  const letterRows: unknown[][] = [
    ["BETANOR — REQUEST FOR QUOTATION"],
    ["Reference", rfq.reference],
    ["Date", new Date(rfq.created_at)],
    ["Requester", rfq.requester_name],
    ["Organization", rfq.organization ?? ""],
    ["Email", rfq.requester_email ?? ""],
    ["Phone", rfq.requester_phone ?? ""],
    ["Request type", rfq.request_type ?? ""],
    ["Price currency", rfq.currency_code],
    ["Required timeline", rfq.timeline ?? ""],
    [],
    ["Letter / requirements"],
    [rfq.requirements ?? "No additional requirements recorded."],
    [],
    ["The numbered item schedule is provided on the separate Item Schedule worksheet."],
  ];
  const letterSheet = XLSX.utils.aoa_to_sheet(letterRows);
  letterSheet["!cols"] = [{ wch: 26 }, { wch: 90 }];
  letterSheet["!merges"] = [XLSX.utils.decode_range("A1:B1"), XLSX.utils.decode_range("A13:B13"), XLSX.utils.decode_range("A15:B15")];
  const header = ["No.", "Item description", "Specifications / notes", "Quantity", "Unit", "Unit price", "Line total", "Currency"];
  const itemRows: unknown[][] = [header];
  let total = 0;
  rfq.items.forEach((item, index) => {
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(item.unit_price) || 0;
    const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
    total += lineTotal;
    itemRows.push([index + 1, item.description, String(item.specifications?.notes ?? ""), quantity, item.unit ?? "", unitPrice, lineTotal, rfq.currency_code]);
  });
  itemRows.push(["", "TOTAL", "", "", "", "", Math.round(total * 100) / 100, rfq.currency_code]);
  const itemsSheet = XLSX.utils.aoa_to_sheet(itemRows);
  itemsSheet["!cols"] = [{ wch: 7 }, { wch: 42 }, { wch: 40 }, { wch: 13 }, { wch: 12 }, { wch: 17 }, { wch: 17 }, { wch: 12 }];
  itemsSheet["!autofilter"] = { ref: `A1:H${Math.max(1, itemRows.length - 1)}` };
  for (let row = 2; row < itemRows.length; row += 1) {
    for (const column of ["F", "G"]) {
      const cell = itemsSheet[`${column}${row}`];
      if (cell) cell.z = `#,##0.00;[Red](#,##0.00)`;
    }
  }
  XLSX.utils.book_append_sheet(workbook, letterSheet, "RFQ Letter");
  XLSX.utils.book_append_sheet(workbook, itemsSheet, "Item Schedule");
  return Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Uint8Array);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  if (!["pdf", "docx", "xlsx"].includes(format)) return NextResponse.json({ error: "Unsupported RFQ export format." }, { status: 404 });
  const result = await readRfq(id);
  if ("error" in result) return result.error;
  const { access, rfq } = result;
  const letter = createRfqLetter(rfq, access.workspace ?? { name: "Betanor" });
  if (format === "pdf") {
    const pdf = generateLetterPdf(letter, access.workspace ?? { name: "Betanor" }, { items: rfq.items, currencyCode: rfq.currency_code });
    return new Response(pdf as unknown as BodyInit, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeFilename(rfq.reference, "pdf")}"`, "Cache-Control": "private, no-store" } });
  }
  if (format === "docx") {
    const document = generateLetterDocx(letter, access.workspace ?? { name: "Betanor" }, { items: rfq.items, currencyCode: rfq.currency_code });
    return new Response(document as unknown as BodyInit, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename="${safeFilename(rfq.reference, "docx")}"`, "Cache-Control": "private, no-store" } });
  }
  const workbook = createWorkbook(rfq);
  return new Response(workbook as unknown as BodyInit, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${safeFilename(rfq.reference, "xlsx")}"`, "Cache-Control": "private, no-store" } });
}
