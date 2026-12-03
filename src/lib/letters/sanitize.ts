const ALLOWED_TAGS = new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "a", "table", "thead", "tbody", "tr", "th", "td", "h1", "h2", "h3", "blockquote", "div", "span", "font"]);
const ALLOWED_ATTRIBUTES = new Set(["href", "target", "rel", "colspan", "rowspan", "style", "color"]);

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
    if (tag === "br") return "<br>";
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
    }
    if (tag === "a" && !attrs.some((attribute) => attribute.startsWith("rel="))) attrs.push('rel="noopener noreferrer"');
    return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>`;
  }).replace(/<\s*\/\s*([a-z0-9]+)\s*>/gi, (full, rawTag: string) => ALLOWED_TAGS.has(rawTag.toLowerCase()) ? `</${rawTag.toLowerCase()}>` : "");
}

export function letterHtmlToText(input: unknown) {
  return sanitizeLetterHtml(input)
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-3])\s*\/?>/gi, "\n")
    .replace(/<\s*li\s*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#39;/g, "'").replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
