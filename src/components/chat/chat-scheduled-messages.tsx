"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ScheduledRow = { id: string; body: string; scheduled_for: string; timezone_name: string };
function currentTimestamp() { return new Date().getTime(); }

export function ChatScheduledMessages({ conversationId }: { conversationId: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ScheduledRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const { data, error: queryError } = await createClient().from("chat_scheduled_messages")
      .select("id,body,scheduled_for,timezone_name").eq("conversation_id",conversationId)
      .is("sent_at",null).is("cancelled_at",null).order("scheduled_for").limit(100);
    if (queryError) setError("Scheduled messages could not be loaded.");
    else { setError(""); setRows((data ?? []) as ScheduledRow[]); }
  }, [conversationId]);
  useEffect(() => { if (open) void refresh(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [open, refresh]);

  async function cancel(id: string) {
    setBusyId(id); setError("");
    const { data, error: cancelError } = await createClient().rpc("chat_cancel_scheduled_message", { message_id_input:id });
    if (cancelError || data !== true) setError(cancelError?.message || "The scheduled message could not be cancelled.");
    else await refresh();
    setBusyId("");
  }
  function beginEdit(row: ScheduledRow) {
    setEditing(row.id); setBody(row.body);
    const date = new Date(row.scheduled_for);
    setScheduledFor(new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16));
  }
  async function saveEdit(id: string) {
    if (!body.trim() || !scheduledFor || new Date(scheduledFor).getTime()<=currentTimestamp()) { setError("Choose a message and a future delivery time."); return; }
    setBusyId(id); setError("");
    const { error: updateError } = await createClient().from("chat_scheduled_messages").update({ body:body.trim(),scheduled_for:new Date(scheduledFor).toISOString(),timezone_name:Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Addis_Ababa",updated_at:new Date().toISOString() }).eq("id",id).is("sent_at",null).is("cancelled_at",null);
    if (updateError) setError(updateError.message || "The scheduled message could not be updated.");
    else { setEditing(null); await refresh(); }
    setBusyId("");
  }

  return <details className="mt-2 border-t border-[var(--betanor-border)] pt-2" onToggle={(event)=>setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-xs font-semibold text-[var(--betanor-blue)]">Scheduled messages</summary>
    {error ? <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p> : null}
    <div className="mt-2 space-y-2">{rows.length ? rows.map((row)=><article key={row.id} className="rounded-lg border border-[var(--betanor-border)] bg-white p-2.5">
      {editing===row.id ? <div className="space-y-2"><textarea aria-label="Scheduled message text" maxLength={10000} value={body} onChange={(event)=>setBody(event.target.value)} rows={2} className="w-full rounded-md border border-[var(--betanor-border)] px-2 py-1.5 text-xs"/><input aria-label="Scheduled delivery time" type="datetime-local" value={scheduledFor} onChange={(event)=>setScheduledFor(event.target.value)} className="min-h-8 rounded-md border border-[var(--betanor-border)] px-2 text-xs"/><div className="flex gap-2"><button type="button" disabled={Boolean(busyId)} onClick={()=>void saveEdit(row.id)} className="min-h-7 rounded-md bg-[var(--betanor-navy)] px-2.5 text-[11px] font-semibold text-white">Save</button><button type="button" onClick={()=>setEditing(null)} className="min-h-7 rounded-md px-2.5 text-[11px]">Cancel</button></div></div> : <><p className="line-clamp-3 whitespace-pre-wrap text-xs text-[var(--betanor-text)]">{row.body}</p><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><time className="text-[10px] text-[var(--betanor-muted)]">{new Date(row.scheduled_for).toLocaleString()}</time><div className="flex gap-3"><button type="button" disabled={Boolean(busyId)} onClick={()=>beginEdit(row)} className="text-[11px] font-semibold text-[var(--betanor-blue)]">Edit</button><button type="button" disabled={Boolean(busyId)} onClick={()=>void cancel(row.id)} className="text-[11px] font-semibold text-rose-700">{busyId===row.id?"Working…":"Cancel"}</button></div></div></>}
    </article>) : <p className="text-xs text-[var(--betanor-muted)]">No scheduled messages in this conversation.</p>}</div>
  </details>;
}
