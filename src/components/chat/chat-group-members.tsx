"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAppDialog } from "@/components/ui/app-dialog-provider";
import type { StaffRosterEntry } from "@/components/chat/staff-presence-roster";

type Member = { profile_id:string; display_name:string; job_title:string|null; department_name:string|null; avatar_path:string|null; member_role:"owner"|"admin"|"member"; can_send_messages:boolean; can_add_members:boolean; can_pin_messages:boolean; can_manage_info:boolean; viewer_can_manage:boolean; viewer_can_add:boolean };

export function ChatGroupMembers({ conversationId,staff,currentUserId }: { conversationId:string;staff:StaffRosterEntry[];currentUserId:string }) {
  const router=useRouter();
  const {confirm}=useAppDialog();
  const [open,setOpen]=useState(false);
  const [members,setMembers]=useState<Member[]>([]);
  const [selected,setSelected]=useState("");
  const [newOwner,setNewOwner]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const refresh=useCallback(async()=>{
    const {data,error:loadError}=await createClient().rpc("chat_list_group_members",{conversation_id_input:conversationId});
    if(loadError)setError(loadError.message||"Group members could not be loaded.");
    else {setMembers((data??[]) as Member[]);setError("");}
  },[conversationId]);
  useEffect(()=>{if(open)void refresh(); // eslint-disable-line react-hooks/set-state-in-effect
  },[open,refresh]);
  const currentIds=useMemo(()=>new Set(members.map((member)=>member.profile_id)),[members]);
  const addable=staff.filter((person)=>!currentIds.has(person.profile_id));
  const canManage=Boolean(members[0]?.viewer_can_manage);
  const canAdd=Boolean(members[0]?.viewer_can_add);
  const currentMember=members.find((member)=>member.profile_id===currentUserId);
  async function addMember(){
    if(!selected||busy)return;setBusy(true);setError("");
    const {error:addError}=await createClient().rpc("chat_group_add_member",{conversation_id_input:conversationId,profile_id_input:selected});
    if(addError)setError(addError.message||"Member could not be added.");else{setSelected("");await refresh();}
    setBusy(false);
  }
  async function removeMember(member:Member){
    if(busy||member.member_role==="owner")return;setBusy(true);setError("");
    const {error:removeError}=await createClient().rpc("chat_group_remove_member",{conversation_id_input:conversationId,profile_id_input:member.profile_id});
    if(removeError)setError(removeError.message||"Member could not be removed.");else await refresh();
    setBusy(false);
  }
  async function savePermissions(member:Member){
    if(busy||member.member_role==="owner")return;setBusy(true);setError("");
    const {error:saveError}=await createClient().rpc("chat_group_set_member_permissions",{
      conversation_id_input:conversationId,profile_id_input:member.profile_id,can_send_input:member.can_send_messages,
      can_add_input:member.can_add_members,can_pin_input:member.can_pin_messages,can_manage_info_input:member.can_manage_info,
    });
    if(saveError)setError(saveError.message||"Permissions could not be saved.");else await refresh();
    setBusy(false);
  }
  async function transferOwnership(){
    if(!newOwner||busy)return;
    const next=members.find((member)=>member.profile_id===newOwner);
    if(!next||!await confirm({title:"Transfer group ownership?",description:`${next.display_name} will become the owner. You will become an administrator.`,confirmLabel:"Transfer ownership"}))return;
    setBusy(true);setError("");
    const {error:transferError}=await createClient().rpc("chat_group_transfer_ownership",{conversation_id_input:conversationId,new_owner_profile_id_input:newOwner});
    if(transferError)setError(transferError.message||"Ownership could not be transferred.");else{setNewOwner("");await refresh();}
    setBusy(false);
  }
  async function leaveGroup(){
    if(busy||currentMember?.member_role==="owner")return;
    if(!await confirm({title:"Leave this conversation?",description:"You will stop receiving messages and will need a member to add you back.",confirmLabel:"Leave conversation",destructive:true}))return;
    setBusy(true);setError("");
    const {data,error:leaveError}=await createClient().rpc("chat_group_leave",{conversation_id_input:conversationId});
    if(leaveError||data!==true)setError(leaveError?.message||"You could not leave this conversation.");
    else router.push("/workspace/chats?view=internal&kind=all");
    setBusy(false);
  }
  return <details className="border-b border-[var(--betanor-border)] bg-slate-50" onToggle={(event)=>{setOpen(event.currentTarget.open);}}>
    <summary className="cursor-pointer list-none px-4 py-2.5 text-xs font-semibold text-[var(--betanor-blue)]">Members{members.length?` · ${members.length}`:""}</summary>
    {open?<div className="space-y-2 border-t border-[var(--betanor-border)] p-3">
      {canAdd&&addable.length?<div className="flex gap-2"><label className="sr-only" htmlFor={`group-member-${conversationId}`}>Add a member</label><select id={`group-member-${conversationId}`} value={selected} onChange={(event)=>setSelected(event.target.value)} className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-xs"><option value="">Add a staff member…</option>{addable.map((person)=><option key={person.profile_id} value={person.profile_id}>{person.display_name}{person.department_name?` · ${person.department_name}`:""}</option>)}</select><button type="button" disabled={busy||!selected} onClick={()=>void addMember()} className="min-h-9 rounded-lg bg-[var(--betanor-navy)] px-3 text-xs font-semibold text-white disabled:opacity-50">Add</button></div>:null}
      <ul className="grid gap-2 sm:grid-cols-2">{members.map((member)=><li key={member.profile_id} className="rounded-lg border border-[var(--betanor-border)] bg-white p-2.5"><div className="flex items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--betanor-navy)] text-[10px] font-bold text-white">{member.display_name.split(/\s+/).slice(0,2).map((part)=>part[0]).join("").toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[var(--betanor-navy)]">{member.display_name}</span><span className="block truncate text-[10px] text-[var(--betanor-muted)]">{member.job_title||member.department_name||"Staff"} · {member.member_role}</span></span>{canManage&&member.member_role!=="owner"?<button type="button" disabled={busy} onClick={()=>void removeMember(member)} className="min-h-7 rounded-md px-2 text-[10px] font-semibold text-rose-700">Remove</button>:null}</div>
      {canManage&&member.member_role!=="owner"?<details className="mt-2"><summary className="cursor-pointer text-[10px] font-semibold text-[var(--betanor-blue)]">Member permissions</summary><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[var(--betanor-text)]">{(["can_send_messages","can_add_members","can_pin_messages","can_manage_info"] as const).map((key)=><label key={key} className="flex items-center gap-1"><input type="checkbox" checked={member[key]} onChange={(event)=>setMembers((current)=>current.map((item)=>item.profile_id===member.profile_id?{...item,[key]:event.target.checked}:item))}/>{key==="can_send_messages"?"Send":key==="can_add_members"?"Add people":key==="can_pin_messages"?"Pin":"Edit info"}</label>)}<button type="button" disabled={busy} onClick={()=>void savePermissions(member)} className="rounded-md bg-blue-50 px-2 py-1 font-semibold text-[var(--betanor-blue)]">Save</button></div></details>:null}
      </li>)}</ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--betanor-border)] pt-2">
        {currentMember?.member_role==="owner"?<div className="flex min-w-0 flex-1 gap-2"><label className="sr-only" htmlFor={`group-owner-${conversationId}`}>Transfer group ownership</label><select id={`group-owner-${conversationId}`} value={newOwner} onChange={(event)=>setNewOwner(event.target.value)} className="min-h-8 min-w-0 flex-1 rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-[10px]"><option value="">Transfer ownership…</option>{members.filter((member)=>member.profile_id!==currentUserId).map((member)=><option key={member.profile_id} value={member.profile_id}>{member.display_name}</option>)}</select><button type="button" disabled={busy||!newOwner} onClick={()=>void transferOwnership()} className="min-h-8 rounded-lg border border-[var(--betanor-border)] px-2 text-[10px] font-semibold">Transfer</button></div>:<span className="text-[10px] text-[var(--betanor-muted)]">Group members only see conversations they belong to.</span>}
        {currentMember?.member_role!=="owner"?<button type="button" disabled={busy} onClick={()=>void leaveGroup()} className="min-h-8 rounded-lg px-2 text-[10px] font-semibold text-rose-700 hover:bg-rose-50">Leave conversation</button>:null}
      </div>
      {error?<p role="alert" className="text-xs text-rose-700">{error}</p>:null}
    </div>:null}
  </details>;
}
