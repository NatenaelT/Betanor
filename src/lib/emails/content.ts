import { letterHtmlToText, sanitizeLetterHtml } from "@/lib/letters/sanitize";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function emailTextToHtml(value: string) {
  return `<p>${value.split(/\r?\n/).map((line) => escapeHtml(line) || "<br>").join("<br>")}</p>`;
}

export function normalizeEmailContent(plainText: unknown, htmlInput: unknown) {
  const sourceText = typeof plainText === "string" ? plainText : "";
  const sourceHtml = typeof htmlInput === "string" ? htmlInput : "";
  const html = sanitizeLetterHtml(sourceHtml.trim() ? sourceHtml : emailTextToHtml(sourceText));
  const text = letterHtmlToText(html);
  return { html, text };
}
