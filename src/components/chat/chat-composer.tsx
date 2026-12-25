"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ChatPollComposer } from "@/components/chat/chat-poll-composer";
import { ChatScheduledMessages } from "@/components/chat/chat-scheduled-messages";
import { createClient } from "@/lib/supabase/client";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function ChatComposer({ conversationId, senderKind, isInternal = false, placeholder = "Write a message…", disabled = false, onSent }: { conversationId: string; senderKind: "agent" | "customer"; isInternal?: boolean; placeholder?: string; disabled?: boolean; onSent?: (body: string) => void }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scheduleAt, setScheduleAt] = useState("");
  const [showScheduler, setShowScheduler] = useState(false);
  const [replyTo, setReplyTo] = useState<{id:string;body:string}|null>(null);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase.channel(`betanor-chat-presence-${conversationId}`, { config: { private: true } });
    channelRef.current = channel;
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") void channel.track({ actor_id: data.user.id, sender_kind: senderKind, typing: false });
      });
    });
    return () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      void supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [conversationId, senderKind]);

  useEffect(()=>{
    const onReply=(event:Event)=>{
      const detail=(event as CustomEvent<{id?:string;body?:string}>).detail;
      if(detail?.id&&typeof detail.body==="string")setReplyTo({id:detail.id,body:detail.body});
    };
    window.addEventListener("betanor-chat-reply",onReply);
    return ()=>window.removeEventListener("betanor-chat-reply",onReply);
  },[]);

  function updateBody(value: string) {
    setBody(value);
    const channel = channelRef.current;
    if (!channel) return;
    void channel.track({ sender_kind: senderKind, typing: value.trim().length > 0 });
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => void channel.track({ sender_kind: senderKind, typing: false }), 1800);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || (!body.trim() && !file)) return;
    if (file && file.size > MAX_FILE_SIZE) { setError("Attachments must be 10 MB or smaller."); return; }
    const sentBody = body.trim();
    setSaving(true); setError(null);
    const supabase = createClient();
    const { data: identity } = await supabase.auth.getUser();
    if (!identity.user) { setError("Your session has expired. Please sign in again."); setSaving(false); return; }
    let attachment: { attachment_path: string; attachment_name: string; attachment_mime_type: string; attachment_size_bytes: number } | null = null;
    if (file) {
      const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_").slice(-120);
      const path = `${conversationId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from("betanor-chat-attachments").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (uploadError) { setError(uploadError.message); setSaving(false); return; }
      attachment = { attachment_path: path, attachment_name: file.name, attachment_mime_type: file.type || "application/octet-stream", attachment_size_bytes: file.size };
    }
    const { error: insertError } = await supabase.from("chat_messages").insert({ conversation_id: conversationId, sender_profile_id: identity.user.id, sender_kind: senderKind, body: body.trim() || `Shared ${file?.name || "attachment"}`, is_internal: isInternal, ...(isInternal&&replyTo?{reply_to_message_id:replyTo.id}:{}), ...attachment });
    if (insertError) { setError(insertError.message); setSaving(false); return; }
    await supabase.rpc("mark_chat_messages_read", { conversation_id_input: conversationId });
    setBody(""); setFile(null); setReplyTo(null); setSaving(false);
    if (channelRef.current) void channelRef.current.track({ sender_kind: senderKind, typing: false });
    if (sentBody) onSent?.(sentBody);
  }

  async function schedule() {
    if (disabled || saving || !body.trim() || !scheduleAt) { setError("Write a message and choose a delivery time."); return; }
    const scheduledFor = new Date(scheduleAt);
    if (!Number.isFinite(scheduledFor.getTime()) || scheduledFor.getTime() <= Date.now()) { setError("Choose a future delivery time."); return; }
    setSaving(true); setError(null);
    const timezoneName = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Addis_Ababa";
    const { error: scheduleError } = await createClient().rpc("chat_schedule_message", {
      conversation_id_input: conversationId,
      body_input: body.trim(),
      scheduled_for_input: scheduledFor.toISOString(),
      timezone_input: timezoneName,
    });
    if (scheduleError) { setError(scheduleError.message || "The message could not be scheduled."); setSaving(false); return; }
    setBody(""); setScheduleAt(""); setShowScheduler(false); setSaving(false); router.refresh();
  }

  return <div className="mt-4 space-y-2">
    {replyTo?<div className="flex items-start gap-2 rounded-lg border-l-2 border-[var(--betanor-blue)] bg-blue-50 px-3 py-2 text-xs"><div className="min-w-0 flex-1"><span className="font-semibold text-[var(--betanor-navy)]">Replying to</span><p className="line-clamp-2 text-[var(--betanor-muted)]">{replyTo.body}</p></div><button type="button" aria-label="Cancel reply" onClick={()=>setReplyTo(null)} className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-white">×</button></div>:null}
    <form onSubmit={send} className="space-y-2">
      <textarea aria-label={placeholder} required={!file} disabled={disabled || saving} value={body} onChange={(event) => updateBody(event.target.value)} rows={2} className="w-full rounded-lg border border-[var(--betanor-border)] px-3 py-2 text-sm disabled:opacity-60" placeholder={placeholder} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={disabled || saving} className="rounded-lg border border-[var(--betanor-border)] px-2 py-1.5 text-lg disabled:opacity-50" aria-label="Add emoji" onClick={() => updateBody(`${body} 😊`)}>😊</button>
        <label className={`inline-flex min-h-8 items-center rounded-lg border border-[var(--betanor-border)] px-3 text-xs font-semibold text-[var(--betanor-navy)] hover:bg-[var(--betanor-surface)] ${disabled || saving ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>📎 Attach<input type="file" disabled={disabled || saving} className="sr-only" accept="image/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
        {file ? <span className="max-w-52 truncate text-xs text-[var(--betanor-muted)]">{file.name}</span> : null}
        {error ? <span role="alert" className="text-xs text-[var(--betanor-danger)]">{error}</span> : null}
        {isInternal ? <button type="button" disabled={saving || disabled} onClick={()=>setShowScheduler((value)=>!value)} className="min-h-8 rounded-lg border border-[var(--betanor-border)] px-2.5 text-xs font-semibold text-[var(--betanor-navy)]">Schedule</button> : null}
        <Button type="submit" size="sm" disabled={saving || disabled}>{saving ? "Sending…" : "Send"}</Button>
      </div>
      {showScheduler ? <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--betanor-border)] bg-slate-50 p-2"><label className="min-w-48 flex-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">Deliver at<input aria-label="Scheduled message delivery time" type="datetime-local" value={scheduleAt} onChange={(event)=>setScheduleAt(event.target.value)} className="mt-1 min-h-9 w-full rounded-md border border-[var(--betanor-border)] bg-white px-2 text-xs text-[var(--betanor-text)]" /></label><Button type="button" size="sm" disabled={saving || disabled} onClick={()=>void schedule()}>{saving ? "Scheduling…" : "Schedule message"}</Button></div> : null}
    </form>
    {isInternal ? <div className="flex flex-wrap items-center gap-2"><ChatPollComposer conversationId={conversationId} onCreated={()=>router.refresh()}/><ChatScheduledMessages conversationId={conversationId}/></div> : null}
  </div>;
}
