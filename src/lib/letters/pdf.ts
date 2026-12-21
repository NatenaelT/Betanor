import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";

import { LETTER_BOTTOM_MARGIN_PT, LETTER_PAGE_HEIGHT_PT, LETTER_PAGE_WIDTH_PT, LETTER_PARAGRAPH_GAP_PT, LETTER_SIDE_MARGIN_PT, LETTER_TOP_MARGIN_PT } from "@/lib/letters/layout";
import { letterBodyParagraphs } from "@/lib/letters/sanitize";
import type { LetterRecord } from "@/lib/letters/types";

type PdfWorkspace = { name: string; legal_name?: string | null; registered_address?: string | null; tin?: string | null; vat_registration_number?: string | null; timezone?: string | null };
type PngRgb = { width: number; height: number; data: Buffer; alpha: Buffer | null };

// Standard Helvetica glyph widths in thousandths of an em, from space through tilde.
const regularWidths = [
  278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
  556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,
];
const boldWidths = [
  278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,
  975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,
  333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,
  611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,
];

type FontTable = { offset: number; length: number };
type EthiopicFont = {
  bytes: Buffer;
  tables: Map<string, FontTable>;
  unitsPerEm: number;
  glyphCount: number;
  horizontalMetricCount: number;
  cmap: { format: 4 | 12; offset: number; length: number };
  glyphForCodePoint: (codePoint: number) => number;
  widthForGlyph: (glyph: number) => number;
  widthAtSize: (character: string, size: number) => number;
  boundingBox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
};

let cachedEthiopicFont: EthiopicFont | null = null;

function loadEthiopicFont(): EthiopicFont {
  if (cachedEthiopicFont) return cachedEthiopicFont;
  const bytes = readFileSync(join(process.cwd(), "public", "fonts", "NotoSansEthiopic.ttf"));
  if (bytes.length < 12) throw new Error("The Ethiopic PDF font is unavailable.");
  const tableCount = bytes.readUInt16BE(4);
  const tables = new Map<string, FontTable>();
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    const tag = bytes.toString("ascii", record, record + 4);
    const offset = bytes.readUInt32BE(record + 8);
    const length = bytes.readUInt32BE(record + 12);
    if (offset + length <= bytes.length) tables.set(tag, { offset, length });
  }
  const required = ["head", "hhea", "hmtx", "maxp", "cmap"];
  if (required.some((tag) => !tables.has(tag))) throw new Error("The Ethiopic PDF font is incomplete.");
  const head = tables.get("head")!;
  const hhea = tables.get("hhea")!;
  const maxp = tables.get("maxp")!;
  const hmtx = tables.get("hmtx")!;
  const cmapTable = tables.get("cmap")!;
  const unitsPerEm = bytes.readUInt16BE(head.offset + 18);
  const glyphCount = bytes.readUInt16BE(maxp.offset + 4);
  const horizontalMetricCount = bytes.readUInt16BE(hhea.offset + 34);
  const cmapCount = bytes.readUInt16BE(cmapTable.offset + 2);
  let selectedCmap: EthiopicFont["cmap"] | null = null;
  let selectedFormat4: EthiopicFont["cmap"] | null = null;
  for (let index = 0; index < cmapCount; index += 1) {
    const record = cmapTable.offset + 4 + index * 8;
    const platform = bytes.readUInt16BE(record);
    const encoding = bytes.readUInt16BE(record + 2);
    const offset = cmapTable.offset + bytes.readUInt32BE(record + 4);
    const format = bytes.readUInt16BE(offset);
    if (format === 12 && (platform === 3 && encoding === 10 || platform === 0)) {
      const length = bytes.readUInt32BE(offset + 4);
      if (offset + length <= bytes.length) {
        selectedCmap = { format: 12, offset, length };
        break;
      }
    }
    if (format === 4 && (platform === 3 && encoding === 1 || platform === 0)) {
      const length = bytes.readUInt16BE(offset + 2);
      if (offset + length <= bytes.length) selectedFormat4 = { format: 4, offset, length };
    }
  }
  const cmap = selectedCmap ?? selectedFormat4;
  if (!cmap || !unitsPerEm || !glyphCount || !horizontalMetricCount) {
    throw new Error("The Ethiopic PDF font has no usable Unicode character map.");
  }
  const glyphForCodePoint = (codePoint: number) => {
    if (cmap.format === 12) {
      const count = bytes.readUInt32BE(cmap.offset + 12);
      let low = 0;
      let high = count - 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const group = cmap.offset + 16 + middle * 12;
        const start = bytes.readUInt32BE(group);
        const end = bytes.readUInt32BE(group + 4);
        if (codePoint < start) high = middle - 1;
        else if (codePoint > end) low = middle + 1;
        else return bytes.readUInt32BE(group + 8) + codePoint - start;
      }
      return 0;
    }
    if (codePoint > 0xffff) return 0;
    const segmentCount = bytes.readUInt16BE(cmap.offset + 6) / 2;
    const endCodes = cmap.offset + 14;
    const startCodes = endCodes + segmentCount * 2 + 2;
    const deltas = startCodes + segmentCount * 2;
    const rangeOffsets = deltas + segmentCount * 2;
    for (let index = 0; index < segmentCount; index += 1) {
      const end = bytes.readUInt16BE(endCodes + index * 2);
      if (codePoint > end) continue;
      const start = bytes.readUInt16BE(startCodes + index * 2);
      if (codePoint < start) return 0;
      const delta = bytes.readInt16BE(deltas + index * 2);
      const rangeOffset = bytes.readUInt16BE(rangeOffsets + index * 2);
      if (!rangeOffset) return (codePoint + delta) & 0xffff;
      const glyphPosition = rangeOffsets + index * 2 + rangeOffset + (codePoint - start) * 2;
      const glyph = bytes.readUInt16BE(glyphPosition);
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
  const widthForGlyph = (glyph: number) => {
    const metric = Math.min(glyph, horizontalMetricCount - 1);
    return bytes.readUInt16BE(hmtx.offset + metric * 4);
  };
  const scaleMetric = (value: number) => Math.round(value * 1000 / unitsPerEm);
  const headView = [
    scaleMetric(bytes.readInt16BE(head.offset + 36)),
    scaleMetric(bytes.readInt16BE(head.offset + 38)),
    scaleMetric(bytes.readInt16BE(head.offset + 40)),
    scaleMetric(bytes.readInt16BE(head.offset + 42)),
  ] as [number, number, number, number];
  const os2 = tables.get("OS/2");
  const capHeight = os2 && os2.length >= 90 && bytes.readUInt16BE(os2.offset) >= 2
    ? scaleMetric(bytes.readInt16BE(os2.offset + 88))
    : scaleMetric(bytes.readInt16BE(hhea.offset + 4));
  const parsed: EthiopicFont = {
    bytes,
    tables,
    unitsPerEm,
    glyphCount,
    horizontalMetricCount,
    cmap,
    glyphForCodePoint,
    widthForGlyph,
    widthAtSize: (character, size) => {
      const codePoint = character.codePointAt(0) ?? 63;
      const glyph = glyphForCodePoint(codePoint);
      return widthForGlyph(glyph || 63) * size / unitsPerEm;
    },
    boundingBox: headView,
    ascent: scaleMetric(bytes.readInt16BE(hhea.offset + 4)),
    descent: scaleMetric(bytes.readInt16BE(hhea.offset + 6)),
    capHeight,
  };
  cachedEthiopicFont = parsed;
  return parsed;
}

function printableText(value: string, font: EthiopicFont) {
  return Array.from(value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-"), (character) => {
    const codePoint = character.codePointAt(0) ?? 63;
    if (codePoint >= 0x20 && codePoint <= 0x7e || character === "•") return character;
    return codePoint <= 0xffff && font.glyphForCodePoint(codePoint) ? character : "?";
  }).join("");
}

function pdfText(value: string) {
  return value.replace(/[\\()]/g, "\\$&").replace(/•/g, "\\225");
}

function textWidth(value: string, size: number, bold: boolean | undefined, font: EthiopicFont) {
  const widths = bold ? boldWidths : regularWidths;
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0) ?? 63;
    if (character === "•") return 350;
    if (codePoint >= 32 && codePoint <= 126) return widths[codePoint - 32];
    return font.widthAtSize(character, 1000);
  })
    .reduce((total, width) => total + width, 0) * size / 1000;
}

function pngRgb(raw: Uint8Array): PngRgb | null {
  try {
    const bytes = Buffer.from(raw);
    if (bytes.readUInt32BE(0) !== 0x89504e47) return null;
    let offset = 8; let width = 0; let height = 0; let colorType = 6; let bitDepth = 8; const chunks: Buffer[] = [];
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset); const type = bytes.toString("ascii", offset + 4, offset + 8); const body = bytes.subarray(offset + 8, offset + 8 + length); offset += 12 + length;
      if (type === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); bitDepth = body[8]; colorType = body[9]; }
      if (type === "IDAT") chunks.push(body);
      if (type === "IEND") break;
    }
    if (!width || !height || width * height > 2_000_000 || bitDepth !== 8 || ![0, 2, 4, 6].includes(colorType)) return null;
    const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : 4;
    const stride = width * channels;
    const packed = inflateSync(Buffer.concat(chunks), { maxOutputLength: (stride + 1) * height });
    if (packed.length !== (stride + 1) * height) return null;
    const pixels = Buffer.alloc(width * height * 3);
    const opacity = colorType === 4 || colorType === 6 ? Buffer.alloc(width * height) : null;
    let hasTransparency = false;
    let inOffset = 0;
    let previous = Buffer.alloc(stride);
    for (let y = 0; y < height; y += 1) {
      const filter = packed[inOffset++]; const row = Buffer.from(packed.subarray(inOffset, inOffset + stride)); inOffset += stride;
      for (let x = 0; x < stride; x += 1) { const left = x >= channels ? row[x - channels] : 0; const up = previous[x] ?? 0; const upperLeft = x >= channels ? previous[x - channels] ?? 0 : 0; if (filter === 1) row[x] = (row[x] + left) & 255; else if (filter === 2) row[x] = (row[x] + up) & 255; else if (filter === 3) row[x] = (row[x] + Math.floor((left + up) / 2)) & 255; else if (filter === 4) { const p = left + up - upperLeft; const pa = Math.abs(p - left); const pb = Math.abs(p - up); const pc = Math.abs(p - upperLeft); row[x] = (row[x] + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upperLeft)) & 255; } }
      for (let x = 0; x < width; x += 1) {
        const source = x * channels;
        const pixel = y * width + x;
        const target = pixel * 3;
        const gray = colorType === 0 || colorType === 4;
        pixels[target] = row[source];
        pixels[target + 1] = row[source + (gray ? 0 : 1)];
        pixels[target + 2] = row[source + (gray ? 0 : 2)];
        if (opacity) {
          const alpha = row[source + channels - 1];
          opacity[pixel] = alpha;
          if (alpha !== 255) hasTransparency = true;
        }
      }
      previous = row;
    }
    return { width, height, data: deflateSync(pixels), alpha: opacity && hasTransparency ? deflateSync(opacity) : null };
  } catch { return null; }
}

function letterheadAsset(name: "header.png" | "footer.png") {
  const image = pngRgb(readFileSync(join(process.cwd(), "public", "letterhead", name)));
  if (!image) throw new Error(`Could not decode letterhead asset ${name}.`);
  return image;
}

function fitImage(name: string, image: PngRgb, width: number, height: number, x: number, y: number) {
  const scale = Math.min(width / image.width, height / image.height);
  const fittedWidth = image.width * scale;
  const fittedHeight = image.height * scale;
  return `q ${fittedWidth.toFixed(4)} 0 0 ${fittedHeight.toFixed(4)} ${(x + (width - fittedWidth) / 2).toFixed(4)} ${(y + (height - fittedHeight) / 2).toFixed(4)} cm /${name} Do Q\n`;
}

function displayDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${Number(match[2])}/${Number(match[3])}/${match[1].slice(-2)}` : value;
}

function wrap(value: string, size: number, maxWidth: number, bold: boolean | undefined, font: EthiopicFont) {
  const lines: string[] = [];
  let current = "";
  for (const raw of value.trim().split(/\s+/)) {
    const word = printableText(raw, font);
    const next = current ? current + " " + word : word;
    if (textWidth(next, size, bold, font) <= maxWidth) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = "";
    for (const character of word) {
      if (textWidth(current + character, size, bold, font) > maxWidth) {
        lines.push(current);
        current = "";
      }
      current += character;
    }
  }
  return [...lines, current];
}

function canonicalSnapshot(letter: LetterRecord) {
  return JSON.stringify({ reference_number: letter.reference_number, letter_date: letter.letter_date, letter_type: letter.letter_type, department_id: letter.department_id, prepared_by: letter.prepared_by, approved_by: letter.approved_by, recipient_name: letter.recipient_name, recipient_title: letter.recipient_title, recipient_organization: letter.recipient_organization, recipient_address: letter.recipient_address, recipient_email: letter.recipient_email, cc: letter.cc, subject: letter.subject, salutation: letter.salutation, body_html: letter.body_html, closing: letter.closing, signatory: letter.signatory, signatory_title: letter.signatory_title, signature_image_data_url: letter.signature_image_data_url, stamp_image_data_url: letter.stamp_image_data_url, signed_by: letter.signed_by, signed_at: letter.signed_at, customer_id: letter.customer_id, employee_id: letter.employee_id, tender_id: letter.tender_id, project_id: letter.project_id, contract_id: letter.contract_id, quotation_id: letter.quotation_id, rfq_id: letter.rfq_id, source_letter_id: letter.source_letter_id, related_type: letter.related_type });
}

export function letterContentHash(letter: LetterRecord) { return createHash("sha256").update(canonicalSnapshot(letter)).digest("hex"); }

function pngFromDataUrl(value: string | null) {
  const match = value ? /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value) : null;
  return match ? Buffer.from(match[1], "base64") : null;
}

type PdfLine = { text: string; size?: number; bold?: boolean; color?: string; gap?: number; align?: "left" | "right"; signatureBlock?: boolean; closing?: boolean; paragraph?: string[] };
export type RfqPdfItem = { description: string; quantity: number | string; unit: string | null; unit_price: number | string; specifications?: Record<string, unknown> | null };

type PdfUnicodeFont = { objectNumber: number; cidForCharacter: Map<string, number> };

function unicodeCharacters(lines: PdfLine[], font: EthiopicFont) {
  const characters = new Set<string>();
  for (const line of lines) {
    for (const paragraph of line.paragraph ?? [line.text]) {
      for (const character of Array.from(printableText(paragraph, font))) {
        const codePoint = character.codePointAt(0) ?? 0;
        if (codePoint > 0x7e && character !== "•") characters.add(character);
      }
    }
  }
  return Array.from(characters).sort((left, right) => (left.codePointAt(0) ?? 0) - (right.codePointAt(0) ?? 0));
}

function hex16(value: number) {
  return value.toString(16).padStart(4, "0").toUpperCase();
}

function addPdfUnicodeFont(font: EthiopicFont, characters: string[], addObject: (content: string) => number): PdfUnicodeFont {
  const cidForCharacter = new Map<string, number>();
  const cidToGid = Buffer.alloc((characters.length + 1) * 2);
  const widths: string[] = [];
  const toUnicodeEntries: string[] = [];
  characters.forEach((character, index) => {
    const cid = index + 1;
    const codePoint = character.codePointAt(0) ?? 0;
    const glyph = font.glyphForCodePoint(codePoint);
    cidForCharacter.set(character, cid);
    cidToGid.writeUInt16BE(glyph, cid * 2);
    widths.push(cid + " [" + Math.round(font.widthForGlyph(glyph) * 1000 / font.unitsPerEm) + "]");
    toUnicodeEntries.push("<" + hex16(cid) + "> <" + hex16(codePoint) + ">");
  });

  const cmapLines = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /NotoSansEthiopic-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
  ];
  for (let offset = 0; offset < toUnicodeEntries.length; offset += 100) {
    const block = toUnicodeEntries.slice(offset, offset + 100);
    cmapLines.push(block.length + " beginbfchar", ...block, "endbfchar");
  }
  cmapLines.push("endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end");
  const toUnicodeStream = cmapLines.join("\n");
  const fontFileObject = addObject(
    "<< /Length " + font.bytes.length + " /Length1 " + font.bytes.length + " >>\nstream\n"
      + font.bytes.toString("binary") + "\nendstream",
  );
  const descriptorObject = addObject(
    "<< /Type /FontDescriptor /FontName /NotoSansEthiopic-Regular /Flags 32 /FontBBox ["
      + font.boundingBox.join(" ") + "] /ItalicAngle 0 /Ascent " + font.ascent
      + " /Descent " + font.descent + " /CapHeight " + font.capHeight
      + " /StemV 80 /FontFile2 " + fontFileObject + " 0 R >>",
  );
  const cidMapObject = addObject(
    "<< /Length " + cidToGid.length + " >>\nstream\n" + cidToGid.toString("binary") + "\nendstream",
  );
  const descendantObject = addObject(
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoSansEthiopic-Regular "
      + "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
      + "/FontDescriptor " + descriptorObject + " 0 R /DW 1000 /W [" + widths.join(" ") + "] "
      + "/CIDToGIDMap " + cidMapObject + " 0 R >>",
  );
  const toUnicodeObject = addObject(
    "<< /Length " + Buffer.byteLength(toUnicodeStream, "binary") + " >>\nstream\n"
      + toUnicodeStream + "\nendstream",
  );
  const objectNumber = addObject(
    "<< /Type /Font /Subtype /Type0 /BaseFont /NotoSansEthiopic-Regular /Encoding /Identity-H "
      + "/DescendantFonts [" + descendantObject + " 0 R] /ToUnicode " + toUnicodeObject + " 0 R >>",
  );
  return { objectNumber, cidForCharacter };
}

function pdfTextOperators(value: string, bold: boolean | undefined, size: number, unicodeFont: PdfUnicodeFont | null) {
  const operators: string[] = [];
  let latin = "";
  let unicode = "";
  const flushLatin = () => {
    if (!latin) return;
    operators.push("/" + (bold ? "F2" : "F1") + " " + size + " Tf (" + pdfText(latin) + ") Tj");
    latin = "";
  };
  const flushUnicode = () => {
    if (!unicode) return;
    operators.push("/F3 " + size + " Tf <" + unicode + "> Tj");
    unicode = "";
  };
  for (const character of Array.from(value)) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x7e || character === "•") {
      flushUnicode();
      latin += character;
      continue;
    }
    flushLatin();
    const cid = unicodeFont?.cidForCharacter.get(character);
    unicode += hex16(cid ?? 0);
  }
  flushLatin();
  flushUnicode();
  return operators.join(" ");
}

function signedDate(value: string) {
  try { return new Intl.DateTimeFormat("en-ET", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Addis_Ababa" }).format(new Date(value)); } catch { return value; }
}

function letterLines(letter: LetterRecord, options: { items?: RfqPdfItem[]; currencyCode?: string } = {}): PdfLine[] {
  const lines: PdfLine[] = [];
  lines.push({ text: `Date: ${displayDate(letter.letter_date)}`, size: 10, align: "right" });
  lines.push({ text: "", gap: 10 });
  lines.push({ text: `Reference number: ${letter.reference_number}`, size: 10, align: "right" });
  lines.push({ text: "", gap: 20 });
  for (const line of [letter.recipient_name, letter.recipient_title, letter.recipient_organization, letter.recipient_address, letter.recipient_email].filter(Boolean).join("\n").split(/\r?\n/)) lines.push({ text: line, size: 10 });
  lines.push({ text: "", gap: 16 });
  lines.push({ text: `Subject: ${letter.subject}`, size: 10, bold: true, color: "0.047 0.149 0.31" });
  lines.push({ text: "", gap: 14 });
  lines.push({ text: letter.salutation, size: 10 });
  for (const paragraph of letterBodyParagraphs(letter.body_html)) {
    lines.push({ text: "", gap: LETTER_PARAGRAPH_GAP_PT });
    lines.push({ text: "", paragraph, size: 11 });
  }
  lines.push({ text: "", gap: 12 });
  lines.push({ text: letter.closing, size: 10, closing: true });
  if (letter.signature_image_data_url || letter.stamp_image_data_url) lines.push({ text: "", gap: 8 }, { text: "", signatureBlock: true });
  else lines.push({ text: "", gap: 24 });
  lines.push({ text: letter.signatory, size: 10, bold: true });
  if (letter.signatory_title) lines.push({ text: letter.signatory_title, size: 9 });
  if (letter.signed_at) lines.push({ text: `Electronically signed ${signedDate(letter.signed_at)}`, size: 8, color: "0.33 0.39 0.48" });
  if (letter.cc) { lines.push({ text: "", gap: 14 }); lines.push({ text: `CC: ${letter.cc}`, size: 8, color: "0.33 0.39 0.48" }); }
  if (options.items?.length) {
    const currencyCode = options.currencyCode ?? "ETB";
    lines.push({ text: "", gap: 18 }, { text: "Requested items", size: 12, bold: true, color: "0.047 0.149 0.31" });
    let total = 0;
    options.items.forEach((item, index) => {
      const quantity = Number(item.quantity) || 0;
      const unitPrice = Number(item.unit_price) || 0;
      const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
      total += lineTotal;
      const notes = String(item.specifications?.notes ?? "").trim();
      lines.push({ text: "", gap: 8 }, { text: `${index + 1}. ${item.description}${notes ? ` — ${notes}` : ""}`, size: 9, bold: true });
      lines.push({ text: `Quantity: ${quantity.toLocaleString("en-ET", { maximumFractionDigits: 2 })}${item.unit ? ` ${item.unit}` : ""} | Unit price: ${currencyCode} ${unitPrice.toLocaleString("en-ET", { minimumFractionDigits: 2 })} | Line total: ${currencyCode} ${lineTotal.toLocaleString("en-ET", { minimumFractionDigits: 2 })}`, size: 8, color: "0.33 0.39 0.48" });
    });
    lines.push({ text: "", gap: 8 }, { text: `Total estimated value: ${currencyCode} ${total.toLocaleString("en-ET", { minimumFractionDigits: 2 })}`, size: 9, bold: true, color: "0.047 0.149 0.31" });
  }
  return lines;
}

export function generateLetterPdf(letter: LetterRecord, workspace: PdfWorkspace, options: { items?: RfqPdfItem[]; currencyCode?: string } = {}) {
  void workspace;
  const header = letterheadAsset("header.png"); const footer = letterheadAsset("footer.png"); const signature = pngRgb(pngFromDataUrl(letter.signature_image_data_url) ?? new Uint8Array()); const stamp = pngRgb(pngFromDataUrl(letter.stamp_image_data_url) ?? new Uint8Array());
  const objects: string[] = []; const pageStreams: string[] = [];
  const pageWidth = LETTER_PAGE_WIDTH_PT;
  const pageHeight = LETTER_PAGE_HEIGHT_PT;
  const left = LETTER_SIDE_MARGIN_PT;
  const maxWidth = pageWidth - 2 * left;
  const headerHeight = pageWidth * header.height / header.width;
  const footerHeight = pageWidth * footer.height / footer.width;
  const firstY = pageHeight - LETTER_TOP_MARGIN_PT - 13;
  const bottomY = LETTER_BOTTOM_MARGIN_PT + 4;
  const signatureWidth = 144;
  const signatureHeight = 36;
  const stampSize = 90;
  const marksHeight = stamp ? stampSize : signatureHeight;
  const textGap = 20;
  const signatoryDetailsHeight = 17 + (letter.signatory_title ? 16 : 0) + (letter.signed_at ? 15 : 0);
  const lines = letterLines(letter, options);
  const ethiopicFont = loadEthiopicFont();
  const addObject = (content: string) => { objects.push(content); return objects.length; };
  const font1 = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const font2 = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const specialCharacters = unicodeCharacters(lines, ethiopicFont);
  const unicodeFont = specialCharacters.length ? addPdfUnicodeFont(ethiopicFont, specialCharacters, addObject) : null;
  function imageObject(image: PngRgb | null) {
    if (!image) return 0;
    const settings = `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /BitsPerComponent 8 /Filter /FlateDecode`;
    const mask = image.alpha && addObject(`<< ${settings} /ColorSpace /DeviceGray /Length ${image.alpha.length} >>\nstream\n${image.alpha.toString("binary")}\nendstream`);
    return addObject(`<< ${settings} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ""} /Length ${image.data.length} >>\nstream\n${image.data.toString("binary")}\nendstream`);
  }
  const headerObject = imageObject(header); const footerObject = imageObject(footer); const signatureObject = imageObject(signature); const stampObject = imageObject(stamp);
  const pageStart = () => "q\n"
    + fitImage("Header", header, pageWidth, headerHeight, 0, pageHeight - headerHeight)
    + fitImage("Footer", footer, pageWidth, footerHeight, 0, 0);
  let stream = pageStart();
  let y = firstY;
  function finishPage() {
    pageStreams.push(stream + "Q");
    stream = pageStart();
    y = firstY;
  }
  for (const line of lines) {
    if (line.signatureBlock) {
      if (!signature && !stamp) continue;
      if (y < bottomY + marksHeight + textGap + signatoryDetailsHeight) finishPage();
      const marksY = y - marksHeight;
      if (signature) stream += fitImage("Signature", signature, signatureWidth, signatureHeight, left, marksY + (marksHeight - signatureHeight) / 2);
      if (stamp) stream += fitImage("OfficialStamp", stamp, stampSize, stampSize, left + (signature ? signatureWidth + 24 : 0), marksY);
      y = marksY - textGap;
      continue;
    }
    if (line.gap) { y -= line.gap; continue; }
    const size = line.size ?? 10;
    const leading = size + 7;
    const wrapped = (line.paragraph ?? [line.text]).flatMap((text) => wrap(text, size, maxWidth - 1, line.bold, ethiopicFont));
    if (line.paragraph && wrapped.length <= 3 && y - (wrapped.length - 1) * leading < bottomY) finishPage();
    if (line.closing) {
      const marksSpace = signature || stamp ? 8 + marksHeight + textGap : 24;
      const blockHeight = wrapped.length * leading + marksSpace + signatoryDetailsHeight;
      if (y - blockHeight < bottomY && firstY - blockHeight >= bottomY) finishPage();
    }
    for (const text of wrapped) {
      if (y < bottomY) finishPage();
      const x = line.align === "right" ? pageWidth - left - textWidth(text, size, line.bold, ethiopicFont) : left;
      stream += (line.color ?? "0.16 0.2 0.27") + " rg BT " + x.toFixed(2) + " " + y.toFixed(2)
        + " Td " + pdfTextOperators(text, line.bold, size, unicodeFont) + " ET\n";
      y -= leading;
    }
  }
  finishPage();
  const pagesObject = addObject("");
  const pageObjectNumbers: number[] = [];
  const xObjects = [`/Header ${headerObject} 0 R`, `/Footer ${footerObject} 0 R`];
  if (signatureObject) xObjects.push(`/Signature ${signatureObject} 0 R`);
  if (stampObject) xObjects.push(`/OfficialStamp ${stampObject} 0 R`);
  const fontResources = "/Font << /F1 " + font1 + " 0 R /F2 " + font2 + " 0 R"
    + (unicodeFont ? " /F3 " + unicodeFont.objectNumber + " 0 R" : "") + " >>";
  const resources = "<< " + fontResources + " /XObject << " + xObjects.join(" ") + " >> >>";
  for (const pageStream of pageStreams) {
    const streamObject = addObject(`<< /Length ${Buffer.byteLength(pageStream, "binary")} >>\nstream\n${pageStream}\nendstream`);
    pageObjectNumbers.push(addObject(`<< /Type /Page /Parent ${pagesObject} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources ${resources} /Contents ${streamObject} 0 R >>`));
  }
  objects[pagesObject - 1] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pageObjectNumbers.length} >>`;
  const catalogObject = addObject(`<< /Type /Catalog /Pages ${pagesObject} 0 R >>`);
  let result = "%PDF-1.4\n%âãÏÓ\n"; const offsets = [0]; objects.forEach((object, index) => { offsets.push(Buffer.byteLength(result, "binary")); result += `${index + 1} 0 obj\n${object}\nendobj\n`; }); const xref = Buffer.byteLength(result, "binary"); result += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`; for (let index = 1; index < offsets.length; index += 1) result += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`; result += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObject} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(result, "binary");
}
