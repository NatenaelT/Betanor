"use client";

import { useEffect, useRef } from "react";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { sanitizeLetterHtml } from "@/lib/letters/sanitize";

const fonts = ["Arial", "Calibri", "Cambria", "Georgia", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"];
const fontSizes = [["8 pt", "1"], ["10 pt", "2"], ["12 pt", "3"], ["14 pt", "4"], ["18 pt", "5"], ["24 pt", "6"], ["36 pt", "7"]];
const blockStyles = [["Normal", "p"], ["Title", "h1"], ["Heading 1", "h2"], ["Heading 2", "h3"], ["Quote", "blockquote"]];
const listStyles = [["Bullets", "ul:disc"], ["Circle bullets", "ul:circle"], ["Square bullets", "ul:square"], ["Numbering", "ol:decimal"], ["1, 2, 3", "ol:decimal"], ["a, b, c", "ol:lower-alpha"], ["A, B, C", "ol:upper-alpha"], ["i, ii, iii", "ol:lower-roman"]];
const lineSpacings = [["Single spacing", "1"], ["1.15 spacing", "1.15"], ["1.5 spacing", "1.5"], ["Double spacing", "2"]];
const paragraphSpacings = [["Compact paragraphs", "0px"], ["Normal paragraph spacing", "8px"], ["Loose paragraphs", "16px"]];
const commandButtons: Array<[string, string, string]> = [["Bold", "B", "bold"], ["Italic", "I", "italic"], ["Underline", "U", "underline"], ["Strikethrough", "S̶", "strikeThrough"], ["Subscript", "x₂", "subscript"], ["Superscript", "x²", "superscript"], ["Bulleted list", "• ≡", "insertUnorderedList"], ["Numbered list", "1. ≡", "insertOrderedList"], ["Align left", "≡", "justifyLeft"], ["Align center", "☰", "justifyCenter"], ["Align right", "≡", "justifyRight"], ["Justify", "▤", "justifyFull"], ["Decrease indent", "⇤", "outdent"], ["Increase indent", "⇥", "indent"], ["Insert quote", "❝", "formatBlock:<blockquote>"], ["Insert horizontal line", "―", "insertHorizontalRule"], ["Remove link", "×↗", "unlink"], ["Undo", "↶", "undo"], ["Redo", "↷", "redo"], ["Clear formatting", "Tx", "removeFormat"]];
const buttonClass = "inline-flex min-h-8 items-center justify-center rounded-md border border-transparent px-2 text-xs font-semibold text-[var(--betanor-header-text)] transition hover:border-[var(--betanor-border)] hover:bg-white focus-visible:outline-2 focus-visible:outline-[var(--betanor-field-focus)] disabled:opacity-40";

export function LetterEditor({ value, onChange, disabled = false, id, showToolbar = true }: { value: string; onChange: (value: string) => void; disabled?: boolean; id?: string; showToolbar?: boolean }) {
  const editor = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const savedRange = useRef<Range | null>(null);
  const { prompt } = useAppDialog();

  useEffect(() => {
    if (editor.current && !initialized.current) {
      editor.current.innerHTML = sanitizeLetterHtml(value || "<p></p>");
      initialized.current = true;
    }
  }, [value]);

  const rememberSelection = () => {
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range && editor.current?.contains(range.commonAncestorContainer)) savedRange.current = range.cloneRange();
  };

  const focusSelection = () => {
    editor.current?.focus();
    const selection = window.getSelection();
    if (savedRange.current && editor.current?.contains(savedRange.current.commonAncestorContainer) && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange.current);
    }
  };

  const sync = () => {
    if (editor.current) onChange(editor.current.innerHTML);
    rememberSelection();
  };

  const command = (name: string, argument?: string) => {
    if (disabled) return;
    focusSelection();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(name, false, argument);
    sync();
  };

  const listStyle = (value: string) => {
    if (disabled) return;
    const [kind, style] = value.split(":");
    focusSelection();
    document.execCommand("styleWithCSS", false, "true");
    const selection = window.getSelection();
    const node = selection?.anchorNode instanceof Element ? selection.anchorNode : selection?.anchorNode?.parentElement;
    let list = node?.closest("ul,ol") as HTMLOListElement | HTMLUListElement | null;
    if (!list || list.tagName.toLowerCase() !== kind) {
      document.execCommand(kind === "ul" ? "insertUnorderedList" : "insertOrderedList", false);
      const nextNode = window.getSelection()?.anchorNode;
      const parent = nextNode instanceof Element ? nextNode : nextNode?.parentElement;
      list = parent?.closest("ul,ol") as HTMLOListElement | HTMLUListElement | null;
    }
    if (list) list.style.listStyleType = style;
    sync();
  };

  const blockStyle = (property: "lineHeight" | "marginBottom", value: string) => {
    if (disabled) return;
    focusSelection();
    const selection = window.getSelection();
    const node = selection?.anchorNode instanceof Element ? selection.anchorNode : selection?.anchorNode?.parentElement;
    const block = node?.closest("p,div,h1,h2,h3,li,blockquote") as HTMLElement | null;
    if (block && editor.current?.contains(block)) block.style[property] = value;
    sync();
  };

  const applyColor = (name: "foreColor" | "hiliteColor", color: string) => command(name, color);

  const link = async () => {
    rememberSelection();
    const url = await prompt({ title: "Add a link", description: "Use a secure web address or email link.", inputLabel: "Link URL", placeholder: "https://example.com", submitLabel: "Insert link", validate: (candidate) => /^(https:\/\/|mailto:)/i.test(candidate) ? null : "Enter a link beginning with https:// or mailto:." });
    if (url) command("createLink", url);
  };

  const table = () => command("insertHTML", "<table><tbody><tr><th>Heading</th><th>Details</th></tr><tr><td>Item</td><td>Details</td></tr><tr><td></td><td></td></tr></tbody></table><p></p>");
  return <div className="overflow-hidden rounded-xl border border-[var(--betanor-field-border)] bg-[var(--betanor-field-background)]">
    {showToolbar ? <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center gap-1 border-b border-[var(--betanor-field-border)] bg-[var(--betanor-surface)] p-2">
      <select aria-label="Paragraph style" title="Paragraph style" disabled={disabled} defaultValue="p" onMouseDown={rememberSelection} onChange={(event) => command("formatBlock", `<${event.target.value}>`)} className="h-8 max-w-32 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{blockStyles.map(([label, tag]) => <option key={tag} value={tag}>{label}</option>)}</select>
      <select aria-label="Font family" title="Font family" disabled={disabled} defaultValue="Arial" onMouseDown={rememberSelection} onChange={(event) => command("fontName", event.target.value)} className="h-8 max-w-36 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{fonts.map((font) => <option key={font}>{font}</option>)}</select>
      <select aria-label="Font size" title="Font size" disabled={disabled} defaultValue="3" onMouseDown={rememberSelection} onChange={(event) => command("fontSize", event.target.value)} className="h-8 w-20 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{fontSizes.map(([label, size]) => <option key={size} value={size}>{label}</option>)}</select>
      {commandButtons.slice(0, 6).map(([label, icon, action]) => <button key={label} type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={rememberSelection} onClick={() => command(action)} className={buttonClass}>{icon}</button>)}
      <label title="Font color" className={`${buttonClass} gap-1`}>A<input aria-label="Font color" type="color" disabled={disabled} defaultValue="#17253b" onMouseDown={rememberSelection} onChange={(event) => applyColor("foreColor", event.target.value)} className="size-4 cursor-pointer border-0 bg-transparent p-0" /></label>
      <label title="Text highlight" className={`${buttonClass} gap-1`}>▰<input aria-label="Text highlight color" type="color" disabled={disabled} defaultValue="#fff176" onMouseDown={rememberSelection} onChange={(event) => applyColor("hiliteColor", event.target.value)} className="size-4 cursor-pointer border-0 bg-transparent p-0" /></label>
      {commandButtons.slice(6, 8).map(([label, icon, action]) => <button key={label} type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={rememberSelection} onClick={() => command(action)} className={buttonClass}>{icon}</button>)}
      <select aria-label="Bullets and numbering" title="Bullets and numbering" disabled={disabled} defaultValue="ul:disc" onMouseDown={rememberSelection} onChange={(event) => listStyle(event.target.value)} className="h-8 max-w-36 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{listStyles.map(([label, value], index) => <option key={`${value}-${index}`} value={value}>{label}</option>)}</select>
      <select aria-label="Line spacing" title="Line spacing" disabled={disabled} defaultValue="1.15" onMouseDown={rememberSelection} onChange={(event) => blockStyle("lineHeight", event.target.value)} className="h-8 max-w-32 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{lineSpacings.map(([label, value]) => <option key={value} value={value}>{label}</option>)}</select>
      <select aria-label="Paragraph spacing" title="Paragraph spacing" disabled={disabled} defaultValue="8px" onMouseDown={rememberSelection} onChange={(event) => blockStyle("marginBottom", event.target.value)} className="h-8 max-w-40 rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs">{paragraphSpacings.map(([label, value]) => <option key={value} value={value}>{label}</option>)}</select>
      {commandButtons.slice(8).map(([label, icon, action]) => <button key={label} type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={rememberSelection} onClick={() => action.startsWith("formatBlock:") ? command("formatBlock", action.split(":")[1]) : command(action)} className={buttonClass}>{icon}</button>)}
      <button type="button" title="Insert link" aria-label="Insert link" disabled={disabled} onMouseDown={rememberSelection} onClick={() => void link()} className={buttonClass}>↗</button>
      <button type="button" title="Insert table" aria-label="Insert table" disabled={disabled} onMouseDown={rememberSelection} onClick={table} className={buttonClass}>▦</button>
    </div> : null}
    <div id={id} ref={editor} contentEditable={!disabled} role="textbox" aria-label={id ? "Rich text message" : "Rich text document"} aria-multiline="true" onInput={sync} onMouseUp={rememberSelection} onKeyUp={rememberSelection} className="min-h-72 p-4 text-sm leading-7 text-[var(--betanor-field-text)] outline-none [&_a]:text-blue-700 [&_a]:underline [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-slate-300 [&_blockquote]:pl-4 [&_h1]:my-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:my-3 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:my-2 [&_h3]:text-lg [&_h3]:font-semibold [&_hr]:my-4 [&_hr]:border-slate-300 [&_li]:ml-0 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6" />
  </div>;
}

export default LetterEditor;
