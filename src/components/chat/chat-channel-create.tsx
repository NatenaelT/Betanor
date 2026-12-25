"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { StaffRosterEntry } from "@/components/chat/staff-presence-roster";

export function ChatChannelCreate({ staff }: { staff: StaffRosterEntry[] }) {
  const router=useRouter();
  const [open,setOpen]=useState(false);
  const [name,setName]=useState("");
  const [description,setDescription]=useState("");
  const [postingMode,setPostingMode]=useState<"admins_only"|"members">("admins_only");
  const [members,setMembers]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError("");
    const {data,error:resultError}=await createClient().rpc("chat_create_internal_channel",{
      name_input:name.trim(),description_input:description.trim(),posting_mode_input:postingMode,member_ids_input:members,
    });
    const row=Array.isArray(data)?data[0]:data;
    if(resultError||!row?.conversation_id){setError(resultError?.message||"The channel could not be created.");setBusy(false);return;}
    router.push(`/workspace/chats?view=internal&kind=channels&conversation=${encodeURIComponent(row.conversation_id)}`);
    router.refresh();
  }
  return <details className="mt-3 rounded-lg border border-[var(--betanor-border)] bg-slate-50" open={open} onToggle={(event)=>setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer list-none px-3 py-2 text-xs font-semibold text-[var(--betanor-blue)]">＋ New channel</summary>
    <form onSubmit={submit} className="space-y-2 border-t border-[var(--betanor-border)] p-3">
      <label className="block text-[10px] font-semibold text-[var(--betanor-muted)]">Channel name<input required maxLength={120} value={name} onChange={(event)=>setName(event.target.value)} className="mt-1 min-h-9 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-xs text-[var(--betanor-text)]" /></label>
      <label className="block text-[10px] font-semibold text-[var(--betanor-muted)]">Description<textarea maxLength={2000} rows={2} value={description} onChange={(event)=>setDescription(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-2 py-1.5 text-xs text-[var(--betanor-text)]" /></label>
      <label className="block text-[10px] font-semibold text-[var(--betanor-muted)]">Who can post<select value={postingMode} onChange={(event)=>setPostingMode(event.target.value as "admins_only"|"members")} className="mt-1 min-h-9 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-xs text-[var(--betanor-text)]"><option value="admins_only">Channel admins only</option><option value="members">All channel members</option></select></label>
      <fieldset><legend className="text-[10px] font-semibold text-[var(--betanor-muted)]">Add members</legend><div className="mt-1 max-h-36 space-y-1 overflow-auto rounded-lg border border-[var(--betanor-border)] bg-white p-2">{staff.map((person)=><label key={person.profile_id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={members.includes(person.profile_id)} onChange={(event)=>setMembers((current)=>event.target.checked?[...current,person.profile_id]:current.filter((id)=>id!==person.profile_id))}/><span className="min-w-0 flex-1 truncate">{person.display_name}</span><span className="text-[10px] text-[var(--betanor-muted)]">{person.job_title||"Staff"}</span></label>)}</div></fieldset>
      {error?<p role="alert" className="text-xs text-rose-700">{error}</p>:null}
      <button type="submit" disabled={busy} className="min-h-9 rounded-lg bg-[var(--betanor-navy)] px-3 text-xs font-semibold text-white disabled:opacity-50">{busy?"Creating…":"Create channel"}</button>
    </form>
  </details>;
}
