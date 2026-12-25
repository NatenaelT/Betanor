"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAppDialog } from "@/components/ui/app-dialog-provider";
import { createClient } from "@/lib/supabase/client";

type Folder = { id: string; name: string; sort_order: number; chat_user_folder_items: Array<{ conversation_id: string }> };

export function ChatPersonalFolders({ workspaceId, conversationId, activeFolderId }: { workspaceId: string; conversationId?: string; activeFolderId?: string }) {
  const router = useRouter();
  const { prompt, confirm } = useAppDialog();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const { data, error: loadError } = await createClient().from("chat_user_folders")
      .select("id,name,sort_order,chat_user_folder_items(conversation_id)").eq("workspace_id",workspaceId).order("sort_order").order("name");
    if (loadError) setError("Your chat folders could not be loaded.");
    else { setFolders((data ?? []) as Folder[]); setError(""); }
  }, [workspaceId]);
  useEffect(() => { void refresh(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [refresh]);

  async function createFolder() {
    const name = await prompt({ title: "Create chat folder", inputLabel: "Folder name", submitLabel: "Create", validate: (value) => !value.trim() ? "Enter a folder name." : value.trim().length > 48 ? "Use 48 characters or fewer." : null });
    if (!name) return;
    setBusy(true); setError("");
    const { data: identity } = await createClient().auth.getUser();
    if (!identity.user) { setError("Your session expired. Sign in again."); setBusy(false); return; }
    const { error: insertError } = await createClient().from("chat_user_folders").insert({ profile_id:identity.user.id,workspace_id:workspaceId,name:name.trim(),sort_order:folders.length });
    if (insertError) setError(insertError.message || "That folder could not be created.");
    else await refresh();
    setBusy(false);
  }
  async function renameFolder(folder: Folder) {
    const name = await prompt({ title: "Rename chat folder", inputLabel: "Folder name", initialValue:folder.name, submitLabel: "Save", validate: (value) => !value.trim() ? "Enter a folder name." : value.trim().length > 48 ? "Use 48 characters or fewer." : null });
    if (!name || name.trim() === folder.name) return;
    setBusy(true); setError("");
    const { error: updateError } = await createClient().from("chat_user_folders").update({ name:name.trim(),updated_at:new Date().toISOString() }).eq("id",folder.id);
    if (updateError) setError(updateError.message || "The folder could not be renamed."); else await refresh();
    setBusy(false);
  }
  async function deleteFolder(folder: Folder) {
    if (!await confirm({ title:"Delete this chat folder?",description:"This removes your folder and its shortcuts only. Conversations and messages stay intact.",confirmLabel:"Delete folder",destructive:true })) return;
    setBusy(true); setError("");
    const { error: deleteError } = await createClient().from("chat_user_folders").delete().eq("id",folder.id);
    if (deleteError) setError(deleteError.message || "The folder could not be deleted."); else { if(activeFolderId===folder.id) router.push("/workspace/chats?view=internal&kind=all"); await refresh(); }
    setBusy(false);
  }
  async function toggleConversation(folder: Folder) {
    if (!conversationId || busy) return;
    setBusy(true); setError("");
    const existing = folder.chat_user_folder_items.some((item)=>item.conversation_id===conversationId);
    const result = existing
      ? await createClient().from("chat_user_folder_items").delete().eq("folder_id",folder.id).eq("conversation_id",conversationId)
      : await createClient().from("chat_user_folder_items").insert({ folder_id:folder.id,conversation_id:conversationId });
    if (result.error) setError(result.error.message || "The conversation could not be organized."); else await refresh();
    setBusy(false);
  }
  async function move(folder: Folder, direction: -1|1) {
    const index=folders.findIndex((item)=>item.id===folder.id); const other=folders[index+direction];
    if (!other || busy) return;
    setBusy(true); setError("");
    const supabase=createClient();
    const results=await Promise.all([
      supabase.from("chat_user_folders").update({sort_order:other.sort_order,updated_at:new Date().toISOString()}).eq("id",folder.id),
      supabase.from("chat_user_folders").update({sort_order:folder.sort_order,updated_at:new Date().toISOString()}).eq("id",other.id),
    ]);
    if(results.some((result)=>result.error)) setError("Folder order could not be saved."); else await refresh();
    setBusy(false);
  }

  return <section className="mt-3 border-t border-[var(--betanor-border)] pt-3" aria-label="Personal chat folders">
    <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-wide text-[var(--betanor-muted)]">Your folders</p><button type="button" disabled={busy} onClick={()=>void createFolder()} className="min-h-7 rounded-md px-2 text-[11px] font-semibold text-[var(--betanor-blue)] hover:bg-blue-50">+ New</button></div>
    <div className="mt-1 space-y-1">{folders.map((folder,index)=><div key={folder.id} className={`rounded-lg px-2 py-1.5 ${activeFolderId===folder.id?"bg-blue-50":"hover:bg-slate-50"}`}>
      <div className="flex items-center gap-1.5"><Link href={`/workspace/chats?view=internal&kind=all&personalFolder=${encodeURIComponent(folder.id)}`} className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--betanor-navy)]">{folder.name}<span className="ml-1 text-[10px] font-normal text-[var(--betanor-muted)]">{folder.chat_user_folder_items.length}</span></Link><button type="button" disabled={busy||index===0} aria-label={`Move ${folder.name} up`} onClick={()=>void move(folder,-1)} className="grid size-6 place-items-center rounded text-[10px] text-slate-500 hover:bg-white disabled:opacity-30">↑</button><button type="button" disabled={busy||index===folders.length-1} aria-label={`Move ${folder.name} down`} onClick={()=>void move(folder,1)} className="grid size-6 place-items-center rounded text-[10px] text-slate-500 hover:bg-white disabled:opacity-30">↓</button><button type="button" disabled={busy} aria-label={`Rename ${folder.name}`} onClick={()=>void renameFolder(folder)} className="grid size-6 place-items-center rounded text-[10px] text-slate-500 hover:bg-white">✎</button><button type="button" disabled={busy} aria-label={`Delete ${folder.name}`} onClick={()=>void deleteFolder(folder)} className="grid size-6 place-items-center rounded text-[10px] text-rose-700 hover:bg-white">×</button></div>
      {conversationId ? <button type="button" disabled={busy} onClick={()=>void toggleConversation(folder)} className="mt-1 text-[10px] font-medium text-[var(--betanor-blue)]">{folder.chat_user_folder_items.some((item)=>item.conversation_id===conversationId)?"Remove current chat":"Add current chat"}</button> : null}
    </div>)}</div>
    {error ? <p role="alert" className="mt-2 text-[10px] text-rose-700">{error}</p> : null}
  </section>;
}
