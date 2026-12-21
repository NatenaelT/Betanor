import { readFileSync } from "node:fs";
import { join } from "node:path";

import { unzipSync, zipSync } from "fflate";

import { LETTER_BOTTOM_MARGIN_PT, LETTER_PAGE_HEIGHT_PT, LETTER_PAGE_WIDTH_PT, LETTER_PARAGRAPH_GAP_PT, LETTER_SIDE_MARGIN_PT, LETTER_TOP_MARGIN_PT } from "@/lib/letters/layout";
import { letterBodyParagraphs } from "@/lib/letters/sanitize";
import type { LetterRecord } from "@/lib/letters/types";

type DocxWorkspace = { name: string; legal_name?: string | null };
export type RfqDocxItem = { description: string; quantity: number | string; unit: string | null; unit_price: number | string; specifications?: Record<string, unknown> | null };

const templatePath = join(process.cwd(), "public", "letterhead", "betanor-letterhead-v3.docx");

function xmlText(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function displayDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${Number(match[2])}/${Number(match[3])}/${match[1].slice(-2)}` : value;
}

function run(text: string, options: { bold?: boolean; color?: string; size?: number } = {}) {
  const size = options.size ?? 22;
  const rPr = `<w:rPr><w:rFonts w:ascii="DM Sans" w:eastAsia="DM Sans" w:hAnsi="DM Sans" w:cs="DM Sans"/><w:color w:val="${options.color ?? "000000"}"/>${options.bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`;
  return `<w:r>${rPr}<w:t xml:space="preserve">${xmlText(text)}</w:t></w:r>`;
}

function paragraph(text: string | string[], options: { align?: "left" | "right"; bold?: boolean; color?: string; size?: number; after?: number } = {}) {
  const alignment = options.align ? `<w:jc w:val="${options.align}"/>` : "";
  const spacing = `<w:spacing w:before="0" w:after="${options.after ?? 120}" w:line="276" w:lineRule="auto"/>`;
  const lines = Array.isArray(text) ? text : [text];
  const runs = lines.map((line) => run(line || " ", { bold: options.bold, color: options.color, size: options.size })).join("<w:r><w:br/></w:r>");
  return `<w:p><w:pPr>${spacing}${alignment}</w:pPr>${runs}</w:p>`;
}

function lineParagraphs(value: string) {
  return value.split(/\r?\n/).map((line) => paragraph(line));
}

function itemScheduleXml(items: RfqDocxItem[], currencyCode: string) {
  if (!items.length) return "";
  const widths = [560, 3900, 1000, 900, 1800, 1920];
  const borders = "<w:tblBorders><w:top w:val=\"single\" w:sz=\"5\" w:color=\"D8E1EF\"/><w:left w:val=\"single\" w:sz=\"5\" w:color=\"D8E1EF\"/><w:bottom w:val=\"single\" w:sz=\"5\" w:color=\"D8E1EF\"/><w:right w:val=\"single\" w:sz=\"5\" w:color=\"D8E1EF\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"D8E1EF\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"D8E1EF\"/></w:tblBorders>";
  const cell = (text: string, width: number, header = false) => `<w:tc><w:tcPr><w:tcW w:w=\"${width}\" w:type=\"dxa\"/>${header ? "<w:shd w:fill=\"102F5F\"/>" : ""}<w:tcMar><w:top w:w=\"70\" w:type=\"dxa\"/><w:left w:w=\"80\" w:type=\"dxa\"/><w:bottom w:w=\"70\" w:type=\"dxa\"/><w:right w:w=\"80\" w:type=\"dxa\"/></w:tcMar></w:tcPr>${paragraph(text, { bold: header, color: header ? "FFFFFF" : "000000", size: 18, after: 0 })}</w:tc>`;
  const row = (values: string[], header = false) => `<w:tr>${values.map((value, index) => cell(value, widths[index], header)).join("")}</w:tr>`;
  const rows = [row(["No.", "Description", "Quantity", "Unit", "Unit price", "Line total"], true)];
  let total = 0;
  items.forEach((item, index) => {
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(item.unit_price) || 0;
    const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
    total += lineTotal;
    const notes = String(item.specifications?.notes ?? "").trim();
    rows.push(row([String(index + 1), `${item.description}${notes ? ` — ${notes}` : ""}`, quantity.toLocaleString("en-ET", { maximumFractionDigits: 2 }), item.unit || "—", `${currencyCode} ${unitPrice.toLocaleString("en-ET", { minimumFractionDigits: 2 })}`, `${currencyCode} ${lineTotal.toLocaleString("en-ET", { minimumFractionDigits: 2 })}`]));
  });
  rows.push(row(["", "Total", "", "", "", `${currencyCode} ${total.toLocaleString("en-ET", { minimumFractionDigits: 2 })}`]));
  return paragraph("Requested items", { bold: true, color: "102F5F", size: 24, after: 120 })
    + `<w:tbl><w:tblPr><w:tblW w:w=\"10080\" w:type=\"dxa\"/><w:tblLayout w:type=\"fixed\"/>${borders}</w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w=\"${width}\"/>`).join("")}</w:tblGrid>${rows.join("")}</w:tbl>`;
}

function bodyXml(letter: LetterRecord, workspace: DocxWorkspace, originalDocumentXml: string, items: RfqDocxItem[], currencyCode: string) {
  const templateSection = originalDocumentXml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/)?.[0];
  if (!templateSection) throw new Error("The Word letterhead is missing its page settings.");
  const section = templateSection
    .replace(/<w:pgSz\b[^>]*\/>/, `<w:pgSz w:w="${Math.round(LETTER_PAGE_WIDTH_PT * 20)}" w:h="${Math.round(LETTER_PAGE_HEIGHT_PT * 20)}"/>`)
    .replace(/<w:pgMar\b[^>]*\/>/, `<w:pgMar w:top="${LETTER_TOP_MARGIN_PT * 20}" w:right="${LETTER_SIDE_MARGIN_PT * 20}" w:bottom="${LETTER_BOTTOM_MARGIN_PT * 20}" w:left="${LETTER_SIDE_MARGIN_PT * 20}" w:header="0" w:footer="0" w:gutter="0"/>`);
  const body: string[] = [];
  body.push(paragraph(`Date: ${displayDate(letter.letter_date)}`, { align: "right", after: 120 }));
  body.push(paragraph(`Reference number: ${letter.reference_number}`, { align: "right", after: 420 }));
  body.push(...lineParagraphs([letter.recipient_name, letter.recipient_title, letter.recipient_organization, letter.recipient_address, letter.recipient_email].filter(Boolean).join("\n")));
  body.push(paragraph(`Subject: ${letter.subject}`, { bold: true, after: 240 }));
  body.push(paragraph(letter.salutation, { after: 180 }));
  for (const lines of letterBodyParagraphs(letter.body_html)) {
    body.push(paragraph(lines, { after: LETTER_PARAGRAPH_GAP_PT * 20 }));
  }
  body.push(paragraph(letter.closing, { after: 360 }));
  body.push(paragraph(letter.signatory, { bold: true, after: 80 }));
  if (letter.signatory_title) body.push(paragraph(letter.signatory_title));
  if (letter.cc) body.push(paragraph(`CC: ${letter.cc}`, { after: 80 }));
  if (items.length) body.push(paragraph("", { after: 300 }), itemScheduleXml(items, currencyCode));
  if (!body.length) body.push(paragraph(workspace.legal_name || workspace.name));
  const editableBody = body.join("")
    .replace("</w:pPr>", '</w:pPr><w:permStart w:id="0" w:edGrp="everyone"/>')
    .replace(/<\/w:p>$/, '<w:permEnd w:id="0"/></w:p>');
  return `<w:body>${editableBody}${section}</w:body>`;
}

/** Fills the supplied Betanor letterhead while preserving its header/footer package parts. */
export function generateLetterDocx(letter: LetterRecord, workspace: DocxWorkspace, options: { items?: RfqDocxItem[]; currencyCode?: string } = {}) {
  const template = readFileSync(templatePath);
  const files = unzipSync(new Uint8Array(template));
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const documentXml = decoder.decode(files["word/document.xml"]);
  files["word/document.xml"] = encoder.encode(documentXml.replace(/<w:body>[\s\S]*?<\/w:body>/, () => bodyXml(letter, workspace, documentXml, options.items ?? [], options.currencyCode ?? "ETB")));
  for (const [part, alignment] of [["header1", "top"], ["footer1", "bottom"]]) {
    const path = `word/${part}.xml`;
    const xml = decoder.decode(files[path]);
    files[path] = encoder.encode(xml.replace(
      /<wp:positionV\b[^>]*>[\s\S]*?<\/wp:positionV>/,
      `<wp:positionV relativeFrom="page"><wp:align>${alignment}</wp:align></wp:positionV>`,
    ));
  }
  const settingsPath = "word/settings.xml";
  const settings = decoder.decode(files[settingsPath]);
  files[settingsPath] = encoder.encode(settings.replace("<w:defaultTabStop", '<w:documentProtection w:edit="readOnly" w:enforcement="1"/><w:defaultTabStop'));
  return Buffer.from(zipSync(files, { level: 6 }));
}
