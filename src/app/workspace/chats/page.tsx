import { revalidatePath } from "next/cache";
import Link from "next/link";

import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatChannelCreate } from "@/components/chat/chat-channel-create";
import { ChatGroupMembers } from "@/components/chat/chat-group-members";
import { ChatPersonalFolders } from "@/components/chat/chat-personal-folders";
import { ChatConversationControls } from "@/components/chat/chat-conversation-controls";
import type { ChatMessageRecord } from "@/components/chat/chat-message";
import { ChatMessageList } from "@/components/chat/chat-message-list";
import { ChatRealtimeBridge } from "@/components/chat/chat-realtime-bridge";
import { ChatWorkActionsPanel } from "@/components/chat/chat-work-actions-panel";
import { TelegramGroupComposer } from "@/components/chat/telegram-group-composer";
import { StaffPresenceRoster, type StaffRosterEntry } from "@/components/chat/staff-presence-roster";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

async function updateConversationStatus(data: FormData) {
  "use server";
  const id = String(data.get("conversationId") ?? "").trim();
  const status = String(data.get("status") ?? "").trim();
  if (!id || !["waiting", "open", "resolved", "closed"].includes(status)) return;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has("chat.manage")) return;
  await supabase.from("chat_conversations").update({ status, updated_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", access.workspaceId);
  revalidatePath("/workspace/chats");
}

export default async function ChatsPage({ searchParams }: { searchParams: Promise<{ conversation?: string; q?: string; page?: string; view?: string; kind?: string; personalFolder?: string; folder?: string; error?: string; created?: string; shared?: string }> }) {
  const { conversation: requestedId, q: rawQuery, page: rawPage, view: rawView, kind: rawKind, personalFolder, folder: rawFolder, error: noticeError, created, shared } = await searchParams;
  const query = (rawQuery || "").trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number(rawPage) || 1));
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const canManageChat = access.hasStaffRole && access.permissions.has("chat.manage");
  const canUseInternalChat = access.hasStaffRole && (canManageChat || access.permissions.has("chat.internal.read"));
  const view = rawView === "support" ? "support" : "internal";
  if (!access.workspaceId || (view === "internal" && !canUseInternalChat) || (view === "support" && !canManageChat)) return <main className="mx-auto max-w-5xl px-5 py-10"><h1 className="text-2xl font-semibold">Chat access is required</h1><p className="mt-2 text-sm text-[var(--betanor-muted)]">Ask an administrator for access to this communication area.</p></main>;

  const folder = rawFolder === "archived" || rawFolder === "trash" ? rawFolder : "inbox";
  const kind = ["private", "groups", "channels", "unread", "directory"].includes(rawKind || "") ? rawKind! : "all";
  const kindLabel = kind === "private" ? "Private chats" : kind === "groups" ? "Groups" : kind === "channels" ? "Channels" : kind === "unread" ? "Unread chats" : kind === "directory" ? "Staff directory" : "All chats";
  const pageHeading = view === "support" ? "Customer chat" : kindLabel === "All chats" ? "Noren" : kindLabel;

  let listQuery = supabase.from("chat_conversations")
    .select("id,reference,customer_id,guest_name,guest_organization,topic,status,conversation_type,support_ticket_id,archived_at,deleted_at,updated_at,telegram_group_bindings(telegram_username,title)")
    .eq("workspace_id", access.workspaceId)
    .order("updated_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  if (view === "support") listQuery = listQuery.eq("conversation_type", "customer_support");
  else if (kind === "private") listQuery = listQuery.eq("conversation_type", "staff_direct");
  else if (kind === "groups") listQuery = listQuery.eq("conversation_type", "staff_group");
  else if (kind === "channels") listQuery = listQuery.eq("conversation_type", "staff_channel");
  else listQuery = listQuery.in("conversation_type", ["staff_direct", "staff_group", "staff_channel", "telegram_group"]);
  if (view === "internal" && kind === "directory") listQuery = listQuery.eq("id", "00000000-0000-0000-0000-000000000000");
  if (view === "internal" && kind === "unread") {
    const { data: unreadRows } = await supabase.from("chat_messages").select("conversation_id").is("read_at", null).neq("sender_profile_id", access.userId).eq("is_internal", true).limit(2000);
    const unreadIds = [...new Set((unreadRows ?? []).map((row) => row.conversation_id))];
    listQuery = unreadIds.length ? listQuery.in("id", unreadIds) : listQuery.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  if (view === "internal" && personalFolder) {
    const { data: folderRows } = await supabase.from("chat_user_folder_items").select("conversation_id").eq("folder_id",personalFolder).limit(2000);
    const folderConversationIds = [...new Set((folderRows ?? []).map((row)=>row.conversation_id))];
    listQuery = folderConversationIds.length ? listQuery.in("id",folderConversationIds) : listQuery.eq("id","00000000-0000-0000-0000-000000000000");
  }
  if (folder === "trash") listQuery = listQuery.not("deleted_at", "is", null);
  else if (folder === "archived") listQuery = listQuery.not("archived_at", "is", null).is("deleted_at", null);
  else listQuery = listQuery.is("archived_at", null).is("deleted_at", null);
  if (query) {
    const safe = query.replace(/[,%()_*"\\]/g, " ").replace(/\s+/g, " ").trim();
    listQuery = listQuery.or(`reference.ilike.%${safe}%,topic.ilike.%${safe}%,guest_name.ilike.%${safe}%,guest_organization.ilike.%${safe}%`);
  }
  const { data: conversations, error } = await listQuery;
  const hasNextPage = (conversations?.length ?? 0) > PAGE_SIZE;
  let visibleConversations = (conversations ?? []).slice(0, PAGE_SIZE);
  if (requestedId && !visibleConversations.some((item) => item.id === requestedId)) {
    let linkedQuery = supabase.from("chat_conversations")
      .select("id,reference,customer_id,guest_name,guest_organization,topic,status,conversation_type,support_ticket_id,archived_at,deleted_at,updated_at,telegram_group_bindings(telegram_username,title)")
      .eq("workspace_id", access.workspaceId).eq("id", requestedId)
      .in("conversation_type", view === "support" ? ["customer_support"] : kind === "private" ? ["staff_direct"] : kind === "groups" ? ["staff_group"] : kind === "channels" ? ["staff_channel"] : ["staff_direct", "staff_group", "staff_channel", "telegram_group"]);
    if (folder === "trash") linkedQuery = linkedQuery.not("deleted_at", "is", null);
    else if (folder === "archived") linkedQuery = linkedQuery.not("archived_at", "is", null).is("deleted_at", null);
    else linkedQuery = linkedQuery.is("archived_at", null).is("deleted_at", null);
    const { data: linkedConversation } = await linkedQuery.maybeSingle();
    if (linkedConversation) visibleConversations = [linkedConversation, ...visibleConversations];
  }
  const selectedId = requestedId && visibleConversations.some((item) => item.id === requestedId) ? requestedId : visibleConversations[0]?.id;
  const selected = visibleConversations.find((item) => item.id === selectedId);
  const [{ data: rosterData }, { data: newestMessages }, { data: pinnedRows }, { data: polls }] = await Promise.all([
    canUseInternalChat ? supabase.rpc("list_chat_staff_roster") : Promise.resolve({ data: [] }),
    selectedId ? supabase.from("chat_messages").select("id,body,sender_kind,sender_profile_id,is_internal,read_at,edited_at,deleted_at,attachment_name,task_id,project_id,reply_to_message_id,poll_vote_revision,reaction_revision,telegram_sender_label,telegram_group_chat_id,telegram_group_message_id,created_at").eq("conversation_id", selectedId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE_SIZE) : Promise.resolve({ data: null }),
    selectedId && canManageChat ? supabase.from("chat_message_pins").select("message_id").eq("conversation_id", selectedId).limit(200) : Promise.resolve({ data: [] }),
    selectedId && view === "internal" ? supabase.from("chat_polls").select("id,message_id,question,multiple_choice,anonymous,quiz_mode,closes_at,closed_at,created_by,chat_poll_options(id,label,sort_order)").eq("conversation_id", selectedId).order("created_at", { ascending: false }).limit(PAGE_SIZE) : Promise.resolve({ data: [] }),
  ]);
  const pinnedIds = new Set((pinnedRows ?? []).map((row) => row.message_id));
  const pollsByMessage = new Map((polls ?? []).map((poll) => [poll.message_id, poll]));
  let messages = ((newestMessages ?? []) as ChatMessageRecord[]).reverse().map((message) => ({ ...message, is_pinned: pinnedIds.has(message.id), poll: pollsByMessage.get(message.id) ?? null }));
  if (messages.length && view === "internal") {
    const messageIds=messages.map((message)=>message.id);
    const parentIds=[...new Set(messages.map((message)=>message.reply_to_message_id).filter((id):id is string=>Boolean(id)))];
    const [reactionResult,parentResult]=await Promise.all([
      supabase.from("chat_message_reactions").select("message_id,profile_id,emoji").in("message_id",messageIds),
      parentIds.length?supabase.from("chat_messages").select("id,body,deleted_at").in("id",parentIds):Promise.resolve({data:[]}),
    ]);
    const reactionMap=new Map<string,Map<string,{count:number;reacted:boolean}>>();
    for(const row of reactionResult.data??[]){const map=reactionMap.get(row.message_id)??new Map();const current=map.get(row.emoji)??{count:0,reacted:false};map.set(row.emoji,{count:current.count+1,reacted:current.reacted||row.profile_id===access.userId});reactionMap.set(row.message_id,map);}
    const parentMap=new Map((parentResult.data??[]).map((parent)=>[parent.id,parent.deleted_at?"Message deleted":parent.body]));
    messages=messages.map((message)=>({...message,reactions:[...(reactionMap.get(message.id)??new Map())].map(([emoji,value])=>({emoji,...value})),reply_preview:message.reply_to_message_id?parentMap.get(message.reply_to_message_id)??null:null}));
  }
  const staff = (rosterData ?? []) as StaffRosterEntry[];
  const telegramGroup = selected ? (Array.isArray(selected.telegram_group_bindings) ? selected.telegram_group_bindings[0] : selected.telegram_group_bindings) : null;
  const channelRecord = selected?.conversation_type === "staff_channel" ? (await supabase.from("chat_channels").select("name,description,posting_mode").eq("conversation_id",selected.id).maybeSingle()).data : null;
  const selectedTitle = channelRecord?.name || telegramGroup?.title || (selected?.customer_id ? selected.guest_name || "Customer" : selected?.guest_name || "Staff conversation");
  const listHref = (targetPage: number) => `/workspace/chats?view=${view}&kind=${kind}&folder=${folder}&page=${targetPage}${query ? `&q=${encodeURIComponent(query)}` : ""}`;
  const canDeleteSelected = selected?.support_ticket_id == null;
  const selectedIsInternal = selected?.conversation_type !== "customer_support";
  const selectedIsReadOnly = folder === "trash";
  const canUseWorkActions = canManageChat || (selectedIsInternal && ["task.create", "task.edit", "task.assign", "project.manage"].some((permission) => access.permissions.has(permission)));

  const threadHref = (id: string) => `/workspace/chats?view=${view}&kind=${kind}&folder=${folder}&conversation=${encodeURIComponent(id)}${query ? `&q=${encodeURIComponent(query)}` : ""}&page=${page}`;
  const viewHref = (nextFolder = folder) => `/workspace/chats?view=${view}&kind=${kind}&folder=${nextFolder}`;
  return <main className="mx-auto max-w-[1600px] px-3 py-5 sm:px-5 lg:px-7 lg:py-7">
    <ChatRealtimeBridge workspaceId={access.workspaceId} conversationId={selectedId} />
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-[var(--betanor-blue)]">{view === "support" ? "CRM · Customer chat" : "Noren · Staff only"}</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--betanor-navy)] sm:text-3xl">{pageHeading}</h1><p className="mt-1 text-sm text-[var(--betanor-muted)]">{view === "support" ? "External customer conversations and sales follow-up." : "Staff conversations remain private to their participants."}</p></div><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">● Live inbox</span></div>
    <nav aria-label="Conversation folders" className="mb-4 flex flex-wrap gap-2">
      {(["inbox", "archived", "trash"] as const).map((item) => <Link key={item} href={viewHref(item)} aria-current={folder === item ? "page" : undefined} className={`rounded-full px-3 py-2 text-xs font-semibold capitalize ${folder === item ? "bg-blue-50 text-[var(--betanor-blue)]" : "text-[var(--betanor-muted)] hover:bg-slate-100"}`}>{item === "trash" ? "Trash" : item === "inbox" ? "Inbox" : "Archived"}</Link>)}
    </nav>
    {created || shared || noticeError ? <p role={noticeError ? "alert" : "status"} className={`mb-4 rounded-xl border px-4 py-2.5 text-xs ${noticeError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{created === "task" ? "Task created and assigned in this conversation." : created === "project" ? "Project created and linked to this conversation." : shared ? "Work item shared in this conversation." : noticeError === "access" ? "You do not have permission for that action." : noticeError === "validation" ? "Check the required fields and date range." : noticeError === "assignee" ? "Choose an active employee using @name, or enter a unique full name." : noticeError === "share" ? "That record could not be shared because it is unavailable to your role." : noticeError === "recipients" ? "Select at least one colleague who has access to internal chat." : noticeError === "create" ? "The internal conversation could not be created." : "The action could not be completed. Please try again."}</p> : null}
    <div className="grid min-h-[min(72vh,720px)] overflow-hidden rounded-2xl border border-[var(--betanor-border)] bg-white shadow-[0_15px_50px_-35px_rgba(8,31,64,.45)] lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
      <aside className={`min-w-0 flex min-h-72 flex-col border-b border-[var(--betanor-border)] lg:min-h-0 lg:border-r lg:border-b-0 ${selected ? "hidden lg:flex" : "flex"}`}>
        <div className="border-b border-[var(--betanor-border)] p-3 sm:p-4">
          <form method="get" className="space-y-2"><input type="hidden" name="view" value={view}/><input type="hidden" name="folder" value={folder}/><label htmlFor="chat-search" className="sr-only">Search conversations</label><input id="chat-search" name="q" defaultValue={query} placeholder={view === "support" ? "Search customer conversations…" : "Search staff chats…"} className="min-h-10 w-full rounded-xl border border-[var(--betanor-border)] bg-slate-50 px-3 text-sm outline-none focus:border-[var(--betanor-blue)]" /></form>
          {canUseInternalChat && view === "internal" && folder === "inbox" ? <StaffPresenceRoster staff={staff} currentUserId={access.userId} /> : null}
          {canUseInternalChat && view === "internal" && access.permissions.has("settings.manage") ? <ChatChannelCreate staff={staff} /> : null}
          {canUseInternalChat && view === "internal" ? <ChatPersonalFolders workspaceId={access.workspaceId} conversationId={selectedId} activeFolderId={personalFolder} /> : null}
        </div>
        <nav aria-label="Conversations" className="max-h-[70vh] flex-1 overflow-y-auto lg:max-h-[65vh]">
          {error ? <p className="p-4 text-sm text-rose-700">Could not load conversations: {error.message}</p> : visibleConversations.length ? visibleConversations.map((item) => {
            const group = Array.isArray(item.telegram_group_bindings) ? item.telegram_group_bindings[0] : item.telegram_group_bindings;
            const title = group?.title || (item.customer_id ? item.guest_name || "Customer" : item.guest_name || "Staff conversation");
            return <div key={item.id} className={`border-b border-slate-100 px-3 py-2.5 ${selectedId === item.id ? "border-l-[3px] border-l-[var(--betanor-blue)] bg-blue-50" : "border-l-[3px] border-l-transparent"}`}>
              <Link href={threadHref(item.id)} className="block rounded-lg px-1 py-1 transition-colors hover:bg-blue-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--betanor-blue)]"><div className="flex items-start justify-between gap-2"><span className="truncate text-sm font-semibold text-[var(--betanor-navy)]">{title}</span><time className="shrink-0 text-[10px] text-[var(--betanor-muted)]">{new Date(item.updated_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</time></div><p className="mt-0.5 truncate text-xs text-[var(--betanor-muted)]">{item.topic || item.reference}</p><span className="mt-1.5 inline-block text-[10px] font-medium capitalize text-[var(--betanor-blue)]">{group ? "Telegram group · connected" : item.conversation_type === "customer_support" ? "Customer chat" : item.conversation_type === "staff_direct" ? "Private chat" : item.conversation_type === "staff_channel" ? "Channel" : "Staff group"} · {item.status}</span></Link>
              {canManageChat || item.conversation_type === "staff_direct" ? <div className="mt-1 flex justify-end"><ChatConversationControls conversationId={item.id} archived={Boolean(item.archived_at)} deleted={Boolean(item.deleted_at)} canDelete={!item.support_ticket_id} compact/></div> : null}
            </div>;
          }) : <p className="p-4 text-sm text-[var(--betanor-muted)]">No {folder === "inbox" ? "active " : folder === "archived" ? "archived " : "deleted "}conversations found.</p>}
        </nav>
        {page > 1 || hasNextPage ? <div className="flex justify-between border-t border-[var(--betanor-border)] p-3 text-xs"><span>Page {page}</span><div className="flex gap-3">{page > 1 ? <Link href={listHref(page - 1)} className="font-semibold text-[var(--betanor-blue)]">Previous</Link> : null}{hasNextPage ? <Link href={listHref(page + 1)} className="font-semibold text-[var(--betanor-blue)]">Next</Link> : null}</div></div> : null}
      </aside>
      <section className={`min-w-0 flex min-h-[430px] flex-col ${selected ? "flex" : "hidden lg:flex"}`} aria-label="Selected conversation">
        {selected ? <><header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--betanor-border)] px-4 py-3 sm:px-5">{requestedId ? <Link href={listHref(page)} aria-label="Back to conversations" className="grid size-10 shrink-0 place-items-center rounded-lg border border-[var(--betanor-border)] text-lg text-[var(--betanor-navy)] hover:bg-slate-50 lg:hidden">←</Link> : null}<div className="min-w-0 flex-1"><h2 className="truncate text-base font-semibold text-[var(--betanor-navy)]">{selectedTitle}</h2><p className="mt-0.5 truncate text-xs text-[var(--betanor-muted)]">{selected.reference}{selected.topic ? ` · ${selected.topic}` : ""}</p></div><div className="flex flex-wrap items-center gap-2">{canManageChat && !telegramGroup && !selectedIsReadOnly ? <form action={updateConversationStatus} className="flex items-center gap-2"><input type="hidden" name="conversationId" value={selected.id}/><label htmlFor="chat-status" className="sr-only">Status</label><select id="chat-status" name="status" defaultValue={selected.status} className="min-h-9 rounded-lg border border-[var(--betanor-border)] bg-white px-2 text-xs"><option value="waiting">Waiting</option><option value="open">Open</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select><Button type="submit" size="sm" variant="outline">Save</Button></form> : null}{canManageChat || selected.conversation_type === "staff_direct" ? <ChatConversationControls conversationId={selected.id} archived={Boolean(selected.archived_at)} deleted={Boolean(selected.deleted_at)} canDelete={canDeleteSelected}/> : null}</div></header>
          {selectedIsReadOnly ? <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">This conversation is in Trash. Restore it to continue the conversation.</div> : selected.archived_at ? <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-[var(--betanor-muted)]">This conversation is archived. Restore it to resume messaging.</div> : null}
          {canUseWorkActions && !telegramGroup && !selectedIsReadOnly && !selected.archived_at ? <ChatWorkActionsPanel conversationId={selected.id} canCreateTask={access.permissions.has("task.create")} canAssignTask={access.permissions.has("task.assign")} canManageProject={access.permissions.has("project.manage")} canShareWork={["task.create", "task.edit", "task.assign", "project.manage"].some((permission) => access.permissions.has(permission))} /> : null}
          {selectedIsInternal && (selected.conversation_type === "staff_group" || selected.conversation_type === "staff_channel") ? <ChatGroupMembers conversationId={selected.id} staff={staff} currentUserId={access.userId ?? ""} /> : null}
          <ChatMessageList key={selected.id} messages={messages} viewerId={access.userId} canPin={canManageChat} conversationId={selected.id}/>
          {selectedIsReadOnly || selected.archived_at ? null : telegramGroup ? canManageChat ? <TelegramGroupComposer conversationId={selected.id}/> : <div className="border-t border-[var(--betanor-border)] px-4 py-3 text-xs text-[var(--betanor-muted)]">This is a connected Telegram group. Your role can read this conversation but cannot reply.</div> : (canManageChat || (selectedIsInternal && canUseInternalChat)) ? <div className="border-t border-[var(--betanor-border)] px-3 pb-3 sm:px-5"><ChatComposer conversationId={selected.id} senderKind="agent" isInternal={selectedIsInternal} placeholder={selected?.customer_id ? "Reply to customer…" : "Message your team…"}/></div> : null}</> : <div className="m-auto px-6 text-center"><p className="text-lg font-semibold text-[var(--betanor-navy)]">Your conversations appear here</p><p className="mt-2 text-sm text-[var(--betanor-muted)]">Select a conversation to read and reply.</p></div>}
      </section>
    </div>
  </main>;
}
