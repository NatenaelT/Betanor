const ALLOWED_TAGS = new Set(["p", "br", "hr", "strong", "b", "em", "i", "u", "s", "strike", "del", "sub", "sup", "ul", "ol", "li", "a", "table", "thead", "tbody", "tr", "th", "td", "h1", "h2", "h3", "blockquote", "div", "span", "font", "pre"]);
const ALLOWED_ATTRIBUTES = new Set(["href", "target", "rel", "colspan", "rowspan", "style", "color", "face", "size", "align", "start", "type"]);

function safeColor(value: string) {
  const color = value.trim().toLowerCase();
  if (/^#[\da-f]{3,8}$/i.test(color)) return color;
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|0?\.\d+|1(?:\.0+)?))?\s*\)$/i.exec(color);
  if (rgb && Number(rgb[1]) <= 255 && Number(rgb[2]) <= 255 && Number(rgb[3]) <= 255) return color;
  if (/^(black|white|red|green|blue|navy|teal|purple|maroon|olive|gray|grey|orange|gold|transparent)$/i.test(color)) return color;
  return null;
}

function safeInlineStyle(value: string) {
  const declarations: string[] = [];
  const safeFonts = new Set(["arial", "calibri", "cambria", "georgia", "tahoma", "times new roman", "trebuchet ms", "verdana"]);
  for (const part of value.split(";")) {
    const separator = part.indexOf(":");
    if (separator < 1) continue;
    const property = part.slice(0, separator).trim().toLowerCase();
    const raw = part.slice(separator + 1).trim();
    if (property === "color" || property === "background-color") {
      const color = safeColor(raw);
      if (color) declarations.push(`${property}:${color}`);
    } else if (property === "text-align" && /^(left|right|center|justify)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "font-weight" && /^(bold|normal|[4-7]00)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "font-style" && /^(italic|normal)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "text-decoration" && /^(underline|line-through|none)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "text-decoration" && /^(underline line-through|line-through underline)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "font-family" && safeFonts.has(raw.replace(/["']/g, "").split(",")[0].trim().toLowerCase())) {
      declarations.push(`${property}:${raw.replace(/[^a-zA-Z0-9 ,"'-]/g, "")}`);
    } else if (property === "font-size" && /^(?:xx-small|x-small|small|medium|large|x-large|xx-large|(?:[6-9]|[1-4]\d)(?:\.\d+)?(?:px|pt|em|rem))$/.test(raw.toLowerCase())) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (["margin-left", "margin-top", "margin-bottom", "padding-left", "text-indent"].includes(property) && /^(?:0(?:px|pt|em|rem)?|[1-9]\d{0,2}(?:\.\d+)?(?:px|pt|em|rem))$/.test(raw.toLowerCase())) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "line-height" && /^(?:normal|[1-3](?:\.\d+)?|[6-9]|[1-4]\d(?:\.\d+)?(?:px|pt|em|rem))$/.test(raw.toLowerCase())) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "list-style-type" && /^(disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman|none)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    } else if (property === "vertical-align" && /^(baseline|sub|super)$/i.test(raw)) {
      declarations.push(`${property}:${raw.toLowerCase()}`);
    }
  }
  return declarations.join(";");
}

function safeHref(value: string) {
  const trimmed = value.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  return "#";
}

/** Small, dependency-free allow-list sanitizer used at the API boundary and in PDF text extraction. */
export function sanitizeLetterHtml(input: unknown) {
  let html = typeof input === "string" ? input : "";
  html = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<\s*(script|style|iframe|object|embed|form|input|textarea|select|button|svg|math)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, "");
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|textarea|select|button|svg|math)\b[^>]*\/?>/gi, "");
  return html.replace(/<\s*([a-z0-9]+)([^>]*)>/gi, (full, rawTag: string, rawAttributes: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (tag === "br" || tag === "hr") return `<${tag}>`;
    const attrs: string[] = [];
    const attributePattern = /([a-zA-Z][\w:-]*)\s*=\s*(["'])(.*?)\2/g;
    let match: RegExpExecArray | null;
    while ((match = attributePattern.exec(rawAttributes))) {
      const name = match[1].toLowerCase();
      if (!ALLOWED_ATTRIBUTES.has(name)) continue;
      if (name === "href") attrs.push(`href="${safeHref(match[3]).replace(/"/g, "&quot;")}"`);
      else if (name === "target") attrs.push(`target="${match[3] === "_blank" ? "_blank" : "_self"}"`);
      else if (name === "rel") attrs.push(`rel="${match[3].replace(/[^a-z\s-]/gi, "").trim()}"`);
      else if (name === "colspan" || name === "rowspan") attrs.push(`${name}="${Math.max(1, Math.min(20, Number(match[3]) || 1))}"`);
      else if (name === "style") { const style = safeInlineStyle(match[3]); if (style) attrs.push(`style="${style}"`); }
      else if (name === "color" && tag === "font") { const color = safeColor(match[3]); if (color) attrs.push(`color="${color}"`); }
      else if (name === "face" && tag === "font" && /^(Arial|Calibri|Cambria|Georgia|Tahoma|Times New Roman|Trebuchet MS|Verdana)$/i.test(match[3])) attrs.push(`face="${match[3]}"`);
      else if (name === "size" && tag === "font" && /^[1-7]$/.test(match[3])) attrs.push(`size="${match[3]}"`);
      else if (name === "align" && /^(left|right|center|justify)$/i.test(match[3])) attrs.push(`align="${match[3].toLowerCase()}"`);
      else if (name === "start" && tag === "ol" && /^\d{1,3}$/.test(match[3])) attrs.push(`start="${match[3]}"`);
      else if (name === "type" && ["ol", "ul"].includes(tag) && /^(1|a|A|i|I|disc|circle|square)$/i.test(match[3])) attrs.push(`type="${match[3]}"`);
    }
    if (tag === "a" && !attrs.some((attribute) => attribute.startsWith("rel="))) attrs.push('rel="noopener noreferrer"');
    return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>`;
  }).replace(/<\s*\/\s*([a-z0-9]+)\s*>/gi, (full, rawTag: string) => ALLOWED_TAGS.has(rawTag.toLowerCase()) ? `</${rawTag.toLowerCase()}>` : "");
}

function decodeHtmlEntities(value: string) {
  const named: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", bull: "•", middot: "·", copy: "©", reg: "®", euro: "€", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…" };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const hex = code[1]?.toLowerCase() === "x";
      const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    }
    return named[code.toLowerCase()] ?? entity;
  });
}

type TextList = { tag: "ol" | "ul"; style: string; next: number };

function listStyleFromAttributes(attributes: string, tag: "ol" | "ul") {
  const style = /\bstyle="([^"]*)"/i.exec(attributes)?.[1] ?? "";
  const cssType = /(?:^|;)\s*list-style-type\s*:\s*([a-z-]+)/i.exec(style)?.[1]?.toLowerCase();
  if (cssType) return cssType;
  const type = /\btype="([^"]+)"/i.exec(attributes)?.[1];
  const typeStyles: Record<string, string> = { "1": "decimal", a: "lower-alpha", A: "upper-alpha", i: "lower-roman", I: "upper-roman", disc: "disc", circle: "circle", square: "square" };
  return type ? typeStyles[type] ?? typeStyles[type.toLowerCase()] ?? (tag === "ol" ? "decimal" : "disc") : tag === "ol" ? "decimal" : "disc";
}

function alphaNumber(number: number, uppercase: boolean) {
  if (number < 1) return `${number}`;
  let value = "";
  for (let current = number; current > 0; current = Math.floor((current - 1) / 26)) value = String.fromCharCode((uppercase ? 65 : 97) + ((current - 1) % 26)) + value;
  return value;
}

function romanNumber(number: number, uppercase: boolean) {
  if (number < 1 || number > 3999) return `${number}`;
  let remaining = number;
  let value = "";
  for (const [amount, numeral] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
    while (remaining >= amount) { value += numeral; remaining -= amount; }
  }
  return uppercase ? value : value.toLowerCase();
}

function listMarker(list: TextList) {
  if (list.tag === "ul") return "•";
  const number = list.next++;
  if (list.style === "lower-alpha") return `${alphaNumber(number, false)}.`;
  if (list.style === "upper-alpha") return `${alphaNumber(number, true)}.`;
  if (list.style === "lower-roman") return `${romanNumber(number, false)}.`;
  if (list.style === "upper-roman") return `${romanNumber(number, true)}.`;
  return `${number}.`;
}

function extractLetterText(html: string, paragraphBreak: string) {
  const tokens = html.match(/<[^>]*>|[^<]+/g) ?? [];
  const lists: TextList[] = [];
  let output = "";
  const lineBreak = (breakText: string) => {
    if (!output) return;
    const trailingBreaks = /\n*$/.exec(output)?.[0].length ?? 0;
    if (trailingBreaks < breakText.length) output += breakText.slice(trailingBreaks);
  };

  for (const token of tokens) {
    if (!token.startsWith("<")) {
      output += decodeHtmlEntities(token).replace(/\s+/g, " ");
      continue;
    }

    const match = /^<\s*(\/?)\s*([a-z0-9]+)\b([^>]*)>/i.exec(token);
    if (!match) continue;
    const closing = Boolean(match[1]);
    const tag = match[2].toLowerCase();
    const attributes = match[3];

    if (tag === "br") { lineBreak("\n"); continue; }
    if (tag === "hr") { lineBreak("\n"); output += "---"; lineBreak("\n"); continue; }
    if (tag === "ol" || tag === "ul") {
      if (closing) { lists.pop(); lineBreak("\n"); }
      else { lineBreak("\n"); lists.push({ tag, style: listStyleFromAttributes(attributes, tag), next: Number(/\bstart="(\d+)"/i.exec(attributes)?.[1] || 1) }); }
      continue;
    }
    if (tag === "li") {
      if (closing) { lineBreak("\n"); continue; }
      lineBreak("\n");
      const list = lists.at(-1);
      if (list) output += `${"  ".repeat(Math.max(0, lists.length - 1))}${listMarker(list)} `;
      continue;
    }
    if (tag === "tr") { lineBreak("\n"); continue; }
    if (tag === "td" || tag === "th") {
      if (!closing && output && !/[\n\t ]$/.test(output)) output += "\t";
      continue;
    }
    if (["p", "div", "pre", "blockquote", "h1", "h2", "h3", "table"].includes(tag)) lineBreak(paragraphBreak);
  }

  return output.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Converts sanitized editor HTML to a readable plain-text alternative, preserving nested list numbering. */
export function letterHtmlToText(input: unknown) {
  return extractLetterText(sanitizeLetterHtml(input), "\n");
}

export function letterBodyParagraphs(input: unknown) {
  return extractLetterText(sanitizeLetterHtml(input), "\n\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.split("\n").map((line) => line.trim()))
    .filter((lines) => lines.some(Boolean));
}
