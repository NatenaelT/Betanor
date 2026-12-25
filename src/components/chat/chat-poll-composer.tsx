"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

export function ChatPollComposer({ conversationId, onCreated }: { conversationId: string; onCreated?: () => void }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [quizMode, setQuizMode] = useState(false);
  const [correctOption, setCorrectOption] = useState(0);
  const [closesAt, setClosesAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createPoll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanOptions = options.map((value) => value.trim()).filter(Boolean);
    if (!question.trim() || cleanOptions.length < 2) { setError("Add a question and at least two options."); return; }
    setBusy(true); setError("");
    const { error: createError } = await createClient().rpc("chat_create_poll", {
      conversation_id_input: conversationId,
      question_input: question.trim(),
      option_inputs: cleanOptions,
      multiple_choice_input: multiple,
      anonymous_input: anonymous,
      closes_at_input: closesAt ? new Date(closesAt).toISOString() : null,
      quiz_mode_input: quizMode,
      correct_option_index_input: quizMode ? correctOption + 1 : null,
    });
    if (createError) { setError(createError.message || "The poll could not be created."); setBusy(false); return; }
    setQuestion(""); setOptions(["", ""]); setMultiple(false); setAnonymous(false); setQuizMode(false); setCorrectOption(0); setClosesAt(""); setOpen(false); setBusy(false); onCreated?.();
  }

  return <div className="relative">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="min-h-8 rounded-lg border border-[var(--betanor-border)] px-2.5 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">Poll</button>
    {open ? <form onSubmit={createPoll} className="absolute bottom-10 left-0 z-20 w-[min(340px,calc(100vw-2rem))] space-y-2 rounded-xl border border-[var(--betanor-border)] bg-white p-3 shadow-xl">
      <div className="flex items-center justify-between"><p className="text-sm font-semibold text-[var(--betanor-navy)]">Create a poll</p><button type="button" aria-label="Close poll form" onClick={() => setOpen(false)} className="grid size-7 place-items-center rounded-full text-slate-500 hover:bg-slate-100">×</button></div>
      <label className="block text-[11px] font-semibold text-[var(--betanor-muted)]">Question<input autoFocus value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} className="mt-1 min-h-9 w-full rounded-lg border border-[var(--betanor-border)] px-2 text-sm text-[var(--betanor-text)]" /></label>
      <fieldset className="space-y-1"><legend className="text-[11px] font-semibold text-[var(--betanor-muted)]">Options</legend>{options.map((option,index) => <div key={index} className="flex gap-1.5"><input aria-label={`Poll option ${index+1}`} value={option} onChange={(event) => setOptions((current) => current.map((entry,item)=>item===index?event.target.value:entry))} maxLength={200} className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--betanor-border)] px-2 text-xs" />{options.length>2 ? <button type="button" aria-label={`Remove option ${index+1}`} onClick={() => setOptions((current) => current.filter((_,item)=>item!==index))} className="min-h-9 rounded-lg px-2 text-rose-700">×</button> : null}</div>)}{options.length<10 ? <button type="button" onClick={() => setOptions((current)=>[...current,""])} className="text-xs font-semibold text-[var(--betanor-blue)]">+ Add option</button> : null}</fieldset>
      <div className="grid grid-cols-2 gap-2 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={multiple} onChange={(event)=>setMultiple(event.target.checked)} />Multiple choice</label><label className="flex items-center gap-2"><input type="checkbox" checked={anonymous} onChange={(event)=>setAnonymous(event.target.checked)} />Anonymous</label></div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={quizMode} onChange={(event)=>setQuizMode(event.target.checked)} />Quiz mode</label>
      {quizMode?<label className="block text-[11px] font-semibold text-[var(--betanor-muted)]">Correct answer<select value={correctOption} onChange={(event)=>setCorrectOption(Number(event.target.value))} className="mt-1 min-h-9 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-xs text-[var(--betanor-text)]">{options.map((option,index)=><option key={index} value={index} disabled={!option.trim()}>{option.trim()||`Option ${index+1}`}</option>)}</select></label>:null}
      <label className="block text-[11px] font-semibold text-[var(--betanor-muted)]">Close at (optional)<input type="datetime-local" value={closesAt} onChange={(event)=>setClosesAt(event.target.value)} className="mt-1 min-h-9 w-full rounded-lg border border-[var(--betanor-border)] px-2 text-xs text-[var(--betanor-text)]" /></label>
      {error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null}
      <button type="submit" disabled={busy} className="min-h-9 rounded-lg bg-[var(--betanor-navy)] px-3 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Creating…" : "Create poll"}</button>
    </form> : null}
  </div>;
}
