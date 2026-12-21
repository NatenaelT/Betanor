import { letterHtmlToText, sanitizeLetterHtml } from "@/lib/letters/sanitize";
import { splitTextLinks } from "@/lib/text-links";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function emailTextToHtml(value: string) {
  const html = (line: string) => splitTextLinks(line).map((segment) => {
    const text = escapeHtml(segment.text);
    if (!segment.href) return text;
    const href = segment.external ? segment.href : new URL(segment.href, "https://betanor.et").toString();
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  }).join("");
  return `<p>${value.split(/\r?\n/).map((line) => html(line) || "<br>").join("<br>")}</p>`;
}

export function normalizeEmailContent(plainText: unknown, htmlInput: unknown) {
  const sourceText = typeof plainText === "string" ? plainText : "";
  const sourceHtml = typeof htmlInput === "string" ? htmlInput : "";
  const html = sanitizeLetterHtml(sourceHtml.trim() ? sourceHtml : emailTextToHtml(sourceText));
  const text = letterHtmlToText(html);
  return { html, text };
}
