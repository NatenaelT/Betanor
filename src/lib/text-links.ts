export type TextLinkSegment = { text: string; href?: string; external?: boolean };

const linkPattern = /(?:https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|\/(?:workspace|customer)\/[^\s<>"']*)/gi;

function trimLinkPunctuation(value: string) {
  let end = value.length;
  while (end > 0 && /[.,!?;:]/.test(value[end - 1])) end -= 1;
  if (value[end - 1] === ")") {
    const opening = (value.slice(0, end).match(/\(/g) || []).length;
    const closing = (value.slice(0, end).match(/\)/g) || []).length;
    if (closing > opening) end -= 1;
  }
  return { link: value.slice(0, end), trailing: value.slice(end) };
}

function safeHref(value: string) {
  if (value.startsWith("/") && !value.startsWith("//")) return { href: value, external: false };
  const href = value.toLowerCase().startsWith("www.") ? `https://${value}` : value;
  try {
    const url = new URL(href);
    if (url.protocol === "http:" || url.protocol === "https:") return { href: url.toString(), external: true };
  } catch {
    return null;
  }
  return null;
}

export function splitTextLinks(value: string): TextLinkSegment[] {
  const segments: TextLinkSegment[] = [];
  let cursor = 0;
  for (const match of value.matchAll(linkPattern)) {
    const start = match.index ?? 0;
    const candidate = match[0];
    const { link, trailing } = trimLinkPunctuation(candidate);
    const normalized = safeHref(link);
    if (!normalized) continue;
    if (start > cursor) segments.push({ text: value.slice(cursor, start) });
    segments.push({ text: link, ...normalized });
    if (trailing) segments.push({ text: trailing });
    cursor = start + candidate.length;
  }
  if (cursor < value.length) segments.push({ text: value.slice(cursor) });
  return segments.length ? segments : [{ text: value }];
}
