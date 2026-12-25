"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { LinkifiedText } from "@/components/ui/linkified-text";
import { ChatPoll, type ChatPollRecord } from "@/components/chat/chat-poll";
import { createClient } from "@/lib/supabase/client";

export type ChatMessageRecord = {
  id: string;
  body: string;
  sender_kind: string;
  sender_profile_id?: string | null;
  is_internal?: boolean;
  read_at?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  attachment_name?: string | null;
  task_id?: string | null;
  project_id?: string | null;
  reply_to_message_id?: string | null;
  reply_preview?: string | null;
  poll_vote_revision?: number;
  reaction_revision?: number;
  reactions?: Array<{ emoji: string; count: number; reacted: boolean }>;
  poll?: ChatPollRecord | null;
  is_pinned?: boolean;
  telegram_sender_label?: string | null;
  telegram_group_chat_id?: string | null;
  telegram_group_message_id?: number | string | null;
  created_at: string;
};

export function ChatMessage({ message, viewerId, compact = false, canPin = false, conversationId, onChanged }: {
  message: ChatMessageRecord;
  viewerId?: string | null;
  compact?: boolean;
  canPin?: boolean;
  conversationId?: string;
  onChanged?: (change: Partial<ChatMessageRecord> & { id: string }) => void;
}) {
  const { confirm, prompt } = useAppDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastReactionRevision = useRef(message.reaction_revision ?? 0);
  const [reactions, setReactions] = useState(message.reactions ?? []);
  const mine = Boolean(viewerId && message.sender_profile_id === viewerId);
  const canEdit = mine && !message.deleted_at && ["agent", "customer"].includes(message.sender_kind);
  const canDelete = !message.deleted_at && (
    (["agent", "customer"].includes(message.sender_kind) && (mine || canPin))
    || (["guest", "telegram_group"].includes(message.sender_kind) && canPin)
  );
  const label = message.sender_kind === "telegram_group" ? message.telegram_sender_label || "Group member" : mine ? "You" : message.sender_kind === "agent" ? "Betanor staff" : message.sender_kind === "customer" ? "Customer" : message.sender_kind === "guest" ? "Guest" : "System";

  const pinned = Boolean(message.is_pinned);

  useEffect(() => {
    if ((message.reaction_revision ?? 0) === lastReactionRevision.current) return;
    lastReactionRevision.current = message.reaction_revision ?? 0;
    void createClient().from("chat_message_reactions").select("emoji,profile_id").eq("message_id",message.id).then(({data})=>{
      const counts=new Map<string,{count:number;reacted:boolean}>();
      for(const row of data??[]){const current=counts.get(row.emoji)??{count:0,reacted:false};counts.set(row.emoji,{count:current.count+1,reacted:current.reacted||row.profile_id===viewerId});}
      setReactions([...counts].map(([emoji,value])=>({emoji,...value})));
    });
  }, [message.id,message.reaction_revision,viewerId]);

  async function change(kind: "edit" | "delete") {
    if ((kind === "edit" ? !canEdit : !canDelete) || busy) return;
    const nextBody = kind === "edit"
      ? await prompt({ title: "Edit message", inputLabel: "Message", initialValue: message.body, submitLabel: "Save changes", validate: (value) => !value.trim() ? "A message cannot be empty." : value.length > (message.telegram_group_chat_id ? 4000 : 10000) ? `Use ${message.telegram_group_chat_id ? "4,000" : "10,000"} characters or fewer.` : null })
      : null;
    if (kind === "edit" && nextBody === null) return;
    if (kind === "delete" && !await confirm({ title: "Delete message?", description: message.sender_kind === "telegram_group" ? "This removes the mirrored entry from Betanor and retains its audit record. It does not delete the original post from Telegram." : "The message will be removed from both sides of the conversation. Its audit record is retained, but the original text and attachment will no longer be visible.", confirmLabel: message.sender_kind === "telegram_group" ? "Remove from Betanor" : "Delete message", destructive: true })) return;
    setBusy(true); setError("");
    const supabase = createClient();
    if (message.sender_kind === "agent" && message.telegram_group_chat_id && message.telegram_group_message_id) {
      const { data, error: telegramError } = await supabase.functions.invoke("telegram-bridge", {
        body: {
          action: kind === "edit" ? "edit_group_reply" : "delete_group_reply",
          messageId: message.id,
          ...(kind === "edit" ? { message: nextBody } : {}),
        },
      });
      if (telegramError || data?.ok !== true) {
        setError(data?.error || telegramError?.message || "Telegram could not update this message.");
        setBusy(false);
        return;
      }
    }
    const { error: actionError } = kind === "edit"
      ? await supabase.rpc("chat_edit_message", { message_id_input: message.id, body_input: nextBody })
      : await supabase.rpc("chat_delete_message", { message_id_input: message.id });
    setBusy(false);
    if (actionError) { setError(actionError.message); return; }
    const changedAt = new Date().toISOString();
    onChanged?.(kind === "edit"
      ? { id: message.id, body: nextBody!, edited_at: changedAt }
      : { id: message.id, body: "Message deleted", deleted_at: changedAt, attachment_name: null, telegram_group_chat_id: null, telegram_group_message_id: null });
  }

  async function togglePin() {
    if (!canPin || !conversationId || busy || message.deleted_at) return;
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { data: identity } = await supabase.auth.getUser();
    if (!identity.user) { setError("Your session has expired. Please sign in again."); setBusy(false); return; }
    const result = pinned
      ? await supabase.from("chat_message_pins").delete().eq("message_id", message.id)
      : await supabase.from("chat_message_pins").insert({ message_id: message.id, conversation_id: conversationId, pinned_by: identity.user.id });
    setBusy(false);
    if (result.error) { setError("This activity could not be pinned. Check your chat access."); return; }
    onChanged?.({ id: message.id, is_pinned: !pinned });
  }

  async function react(emoji:string){
    if(!viewerId||message.deleted_at||busy)return;
    const {error:reactionError}=await createClient().rpc("chat_toggle_message_reaction",{message_id_input:message.id,emoji_input:emoji});
    if(reactionError){setError(reactionError.message||"Your reaction could not be saved.");return;}
    const existing=reactions.find((item)=>item.emoji===emoji);
    const next=existing
      ? existing.reacted ? reactions.map((item)=>item.emoji===emoji?{...item,count:Math.max(0,item.count-1),reacted:false}:item).filter((item)=>item.count>0) : reactions.map((item)=>item.emoji===emoji?{...item,count:item.count+1,reacted:true}:item)
      : [...reactions,{emoji,count:1,reacted:true}];
    setReactions(next);onChanged?.({id:message.id,reactions:next});
  }

  function reply(){
    if(message.deleted_at)return;
    window.dispatchEvent(new CustomEvent("betanor-chat-reply",{detail:{id:message.id,body:message.body}}));
  }

  return <article className={`group flex ${mine ? "justify-end" : "justify-start"}`}>
    <div className={`${compact ? "max-w-[88%]" : "max-w-[86%] sm:max-w-[75%]"} min-w-0 rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${mine ? "rounded-br-sm bg-[var(--betanor-navy)] text-white" : message.is_internal ? "rounded-bl-sm bg-amber-50 text-[var(--betanor-text)]" : "rounded-bl-sm bg-slate-100 text-[var(--betanor-text)]"}`}>
      <div className={`mb-1 text-[10px] font-semibold uppercase tracking-wide ${mine ? "text-blue-100" : "text-[var(--betanor-muted)]"}`}>{label}{message.is_internal ? " · internal" : ""}</div>
      <p className={`whitespace-pre-wrap break-words ${message.deleted_at ? "italic opacity-65" : ""}`}>{message.deleted_at ? "Message deleted" : <LinkifiedText text={message.body} />}</p>
      {!message.deleted_at&&message.reply_preview?<div className={`mb-2 rounded-md border-l-2 px-2 py-1 text-[10px] ${mine?"border-blue-200 bg-white/10":"border-[var(--betanor-blue)] bg-white/70"}`}><span className="font-semibold">Replying to</span><p className="line-clamp-2 whitespace-pre-wrap">{message.reply_preview}</p></div>:null}
      {!message.deleted_at && message.task_id ? <Link className={`mt-2 block text-xs font-semibold underline ${mine ? "text-blue-100" : "text-[var(--betanor-blue)]"}`} href={`/workspace/tasks/${message.task_id}`}>Open linked task</Link> : null}
      {!message.deleted_at && message.project_id ? <Link className={`mt-2 block text-xs font-semibold underline ${mine ? "text-blue-100" : "text-[var(--betanor-blue)]"}`} href={`/workspace/projects/${message.project_id}`}>Open linked project</Link> : null}
      {!message.deleted_at && message.attachment_name ? <a className={`mt-2 block text-xs font-semibold underline ${mine ? "text-blue-100" : "text-[var(--betanor-blue)]"}`} href={`/api/chat/attachments/${message.id}`} target="_blank" rel="noreferrer">📎 {message.attachment_name}</a> : null}
      {!message.deleted_at && message.poll ? <ChatPoll poll={message.poll} voteRevision={message.poll_vote_revision} /> : null}
      <div className={`mt-1.5 flex items-center justify-end gap-2 text-[10px] ${mine ? "text-blue-100" : "text-[var(--betanor-muted)]"}`}>
        <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
        {message.edited_at && !message.deleted_at ? <span>Edited</span> : null}
        {mine && !message.deleted_at ? <span>{message.read_at ? "Seen" : "Sent"}</span> : null}
      </div>
      {pinned ? <p className={`mt-1 text-right text-[10px] font-semibold ${mine ? "text-amber-200" : "text-amber-700"}`}>📌 Pinned activity</p> : null}
      {!message.deleted_at&&message.is_internal?<div className={`mt-2 flex flex-wrap items-center justify-end gap-1 ${mine?"text-blue-100":"text-[var(--betanor-muted)]"}`}>
        {(["👍","❤️","😂"] as const).map((emoji)=>{const item=reactions.find((reaction)=>reaction.emoji===emoji);return <button key={emoji} type="button" onClick={()=>void react(emoji)} aria-pressed={Boolean(item?.reacted)} className={`min-h-7 rounded-full border px-2 text-[11px] ${item?.reacted?"border-amber-300 bg-amber-100 text-amber-900":"border-transparent hover:border-slate-200 hover:bg-white/70"}`}>{emoji}{item?.count?` ${item.count}`:""}</button>;})}
        <button type="button" onClick={reply} className="min-h-7 rounded-md px-2 text-[10px] font-semibold hover:bg-white/60">Reply</button>
        <button type="button" onClick={()=>void navigator.clipboard?.writeText(message.body)} className="min-h-7 rounded-md px-2 text-[10px] font-semibold hover:bg-white/60">Copy</button>
      </div>:null}
      {canEdit || canDelete ? <div className={`mt-1 flex justify-end gap-3 text-[11px] ${mine ? "text-blue-100" : "text-[var(--betanor-muted)]"}`}>
        {canEdit ? <button type="button" disabled={busy} onClick={() => void change("edit")} className="underline-offset-2 hover:underline focus-visible:underline">Edit</button> : null}
        {canDelete ? <button type="button" disabled={busy} onClick={() => void change("delete")} className="underline-offset-2 hover:underline focus-visible:underline">Delete</button> : null}
      </div> : null}
      {canPin && !message.deleted_at ? <div className={`mt-1 flex justify-end ${mine ? "text-blue-100" : "text-[var(--betanor-muted)]"}`}><button type="button" disabled={busy} onClick={() => void togglePin()} aria-pressed={pinned} className="min-h-7 rounded-md px-2 text-[10px] font-semibold hover:bg-black/5">{pinned ? "Unpin activity" : "Pin activity"}</button></div> : null}
      {error ? <p role="alert" className="mt-2 rounded bg-rose-100 px-2 py-1 text-xs text-rose-800">{error}</p> : null}
    </div>
  </article>;
}
