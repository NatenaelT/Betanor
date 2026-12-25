"use client";

import { useCallback, useEffect, useState } from "react";

import { createClient } from "@/lib/supabase/client";

type PollOption = { id: string; label: string; sort_order: number };
export type ChatPollRecord = {
  id: string;
  message_id: string;
  question: string;
  multiple_choice: boolean;
  anonymous: boolean;
  quiz_mode: boolean;
  closes_at: string | null;
  closed_at: string | null;
  created_by: string;
  chat_poll_options: PollOption[];
};
type PollResult = { option_id: string; label: string; vote_count: number; total_votes: number; percent: number; my_vote: boolean; is_correct: boolean | null };

export function ChatPoll({ poll, voteRevision = 0 }: { poll: ChatPollRecord; voteRevision?: number }) {
  const [results, setResults] = useState<PollResult[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(Boolean(poll.closed_at));
  const [canClose, setCanClose] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const { data, error: resultError } = await supabase.rpc("chat_get_poll_results", { poll_id_input: poll.id });
    if (!resultError && Array.isArray(data)) {
      const next = data as PollResult[];
      setResults(next);
      setSelected(next.filter((row) => row.my_vote).map((row) => row.option_id));
    }
  }, [poll.id]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    void refresh(); // eslint-disable-line react-hooks/set-state-in-effect
    void supabase.auth.getUser().then(({ data }) => { if (active) setCanClose(data.user?.id === poll.created_by); });
    const channel = supabase.channel(`betanor-chat-poll-${poll.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_messages", filter: `id=eq.${poll.message_id}` }, () => void refresh())
      .subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, [poll.created_by, poll.id, poll.message_id, refresh, voteRevision]);

  const isClosed = closed || Boolean(poll.closed_at);
  async function vote() {
    if (busy || isClosed || selected.length === 0) return;
    setBusy(true); setError("");
    const { error: voteError } = await createClient().rpc("chat_vote_poll", { poll_id_input: poll.id, option_ids_input: selected });
    if (voteError) setError(voteError.message || "Your vote could not be saved.");
    else await refresh();
    setBusy(false);
  }

  async function closePoll() {
    if (busy || !canClose) return;
    setBusy(true); setError("");
    const { data, error: closeError } = await createClient().rpc("chat_close_poll", { poll_id_input: poll.id });
    if (closeError || data !== true) setError(closeError?.message || "You do not have permission to close this poll.");
    else setClosed(true);
    setBusy(false);
  }

  return <section className="mt-3 w-full max-w-md rounded-xl border border-[var(--betanor-border)] bg-white p-3 text-[var(--betanor-text)] shadow-sm" aria-label="Poll">
    <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-wide text-[var(--betanor-blue)]">{poll.quiz_mode ? "Quiz" : "Poll"}{poll.anonymous ? " · anonymous" : ""}</p><h3 className="mt-1 text-sm font-semibold">{poll.question}</h3></div><span className="shrink-0 text-[10px] text-[var(--betanor-muted)]">{isClosed ? "Closed" : `${results[0]?.total_votes ?? 0} votes`}</span></div>
    <div className="mt-3 space-y-2">{poll.chat_poll_options.slice().sort((a,b)=>a.sort_order-b.sort_order).map((option) => {
      const result = results.find((row) => row.option_id === option.id);
      const checked = selected.includes(option.id);
      return <label key={option.id} className={`relative flex min-h-10 cursor-pointer items-center gap-2 overflow-hidden rounded-lg border px-2.5 py-2 text-xs ${checked ? "border-[var(--betanor-blue)] bg-blue-50" : "border-slate-200 hover:bg-slate-50"}`}>
        {result ? <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-blue-100/70" style={{ width: `${Math.max(0, Math.min(100, result.percent))}%` }} /> : null}
        <input className="relative accent-[var(--betanor-blue)]" type={poll.multiple_choice ? "checkbox" : "radio"} name={`poll-${poll.id}`} checked={checked} disabled={isClosed || busy} onChange={() => setSelected((current) => poll.multiple_choice ? checked ? current.filter((id) => id !== option.id) : [...current, option.id] : [option.id])} />
        <span className="relative min-w-0 flex-1">{option.label}{result?.is_correct?" · Correct answer":""}</span><span className="relative tabular-nums text-[10px] text-[var(--betanor-muted)]">{result ? `${result.percent}% · ${result.vote_count}` : ""}</span>
      </label>;
    })}</div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] text-[var(--betanor-muted)]">{poll.multiple_choice ? "Choose one or more options" : "Choose one option"}{poll.closes_at && !isClosed ? ` · Closes ${new Date(poll.closes_at).toLocaleString()}` : ""}</p><div className="flex gap-2">{!isClosed ? <button type="button" disabled={busy || selected.length===0} onClick={() => void vote()} className="min-h-8 rounded-lg bg-[var(--betanor-navy)] px-3 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Vote"}</button> : null}{canClose && !isClosed ? <button type="button" disabled={busy} onClick={() => void closePoll()} className="min-h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-[var(--betanor-navy)]">Close poll</button> : null}</div></div>
    {error ? <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p> : null}
  </section>;
}
