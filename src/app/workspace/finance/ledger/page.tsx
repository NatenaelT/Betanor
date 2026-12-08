import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { JournalEntryForm, type JournalEntryLineInput } from "@/components/finance/journal-entry-form";
import { ConfirmActionButton } from "@/components/ui/confirm-action-button";
import { PageControls } from "@/components/ui/page-controls";
import { formatEtb } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

async function saveEntry(entryId: string | null, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const memo = String(data.get("memo") ?? "").trim();
  const entryDate = String(data.get("entryDate") ?? "");
  const rawLines = String(data.get("journalLines") ?? "");
  if (!memo || memo.length > 240 || !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
    redirect("/workspace/finance/ledger?journal_error=invalid");
  }

  let submittedLines: unknown;
  try {
    submittedLines = JSON.parse(rawLines);
  } catch {
    redirect("/workspace/finance/ledger?journal_error=invalid");
  }
  if (!Array.isArray(submittedLines) || submittedLines.length < 2 || submittedLines.length > 100) {
    redirect("/workspace/finance/ledger?journal_error=invalid");
  }

  const maximumCents = 99_999_999_999_999;
  const amountToCents = (value: unknown) => {
    if (typeof value !== "string" || !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(value)) return null;
    const [whole, fraction = ""] = value.split(".");
    const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
    return Number.isSafeInteger(cents) && cents <= maximumCents ? cents : null;
  };
  const centsToAmount = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const journalLines: Array<{ account_id: string; description: string | null; debit: string; credit: string }> = [];
  let debitTotal = 0;
  let creditTotal = 0;

  for (const value of submittedLines) {
    if (!value || typeof value !== "object") redirect("/workspace/finance/ledger?journal_error=invalid");
    const line = value as Record<string, unknown>;
    const accountId = typeof line.accountId === "string" ? line.accountId : "";
    const description = typeof line.description === "string" ? line.description.trim() : "";
    const debit = amountToCents(line.debit);
    const credit = amountToCents(line.credit);
    if (!uuidPattern.test(accountId) || description.length > 240 || debit === null || credit === null || (debit > 0) === (credit > 0)) {
      redirect("/workspace/finance/ledger?journal_error=invalid");
    }
    debitTotal += debit;
    creditTotal += credit;
    if (!Number.isSafeInteger(debitTotal) || !Number.isSafeInteger(creditTotal) || debitTotal > maximumCents || creditTotal > maximumCents) redirect("/workspace/finance/ledger?journal_error=invalid");
    journalLines.push({ account_id: accountId, description: description || null, debit: centsToAmount(debit), credit: centsToAmount(credit) });
  }
  if (debitTotal <= 0 || debitTotal !== creditTotal) redirect("/workspace/finance/ledger?journal_error=unbalanced");

  const entryNumber = entryId ? null : `JE-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const { data: savedId, error } = await supabase.rpc("finance_save_manual_journal", {
    p_workspace_id: access.workspaceId,
    p_entry_id: entryId,
    p_entry_number: entryNumber,
    p_entry_date: entryDate,
    p_memo: memo,
    p_lines: journalLines,
  });
  if (error || !savedId) redirect("/workspace/finance/ledger?journal_error=save");
  revalidatePath("/workspace/finance/ledger");
  revalidatePath("/workspace/finance");
  redirect("/workspace/finance/ledger?journal_saved=1");
}

async function postEntry(entryId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.approve")) return;
  const { error } = await supabase.rpc("finance_post_manual_journal", { p_entry_id: entryId, p_workspace_id: access.workspaceId });
  if (!error) { revalidatePath("/workspace/finance/ledger"); revalidatePath("/workspace/finance"); }
}

async function deleteEntry(entryId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const { error } = await supabase.from("journal_entries").delete().eq("id", entryId).eq("workspace_id", access.workspaceId).eq("status", "draft");
  if (!error) { revalidatePath("/workspace/finance/ledger"); revalidatePath("/workspace/finance"); }
}

async function createAccount(data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const code = String(data.get("accountCode") ?? "").trim();
  const name = String(data.get("accountName") ?? "").trim();
  const type = String(data.get("accountType") ?? "");
  if (!/^[A-Za-z0-9._/-]{1,32}$/.test(code) || !name || name.length > 120 || !["asset", "liability", "equity", "income", "expense"].includes(type)) redirect("/workspace/finance/ledger?account_error=invalid");
  const { error } = await supabase.from("chart_of_accounts").insert({ workspace_id: access.workspaceId, account_code: code, name, account_type: type, is_active: true });
  if (error) redirect(`/workspace/finance/ledger?account_error=${error.code === "23505" ? "duplicate" : "save"}`);
  revalidatePath("/workspace/finance/ledger");
  redirect("/workspace/finance/ledger?account_saved=created");
}

async function toggleAccount(accountId: string, isActive: boolean) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const { error } = await supabase.from("chart_of_accounts").update({ is_active: !isActive }).eq("id", accountId).eq("workspace_id", access.workspaceId);
  if (error) redirect("/workspace/finance/ledger?account_error=save");
  revalidatePath("/workspace/finance/ledger");
  redirect(`/workspace/finance/ledger?account_saved=${isActive ? "deactivated" : "reactivated"}`);
}

async function updateAccount(accountId: string, data: FormData) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const code = String(data.get("accountCode") ?? "").trim();
  const name = String(data.get("accountName") ?? "").trim();
  const type = String(data.get("accountType") ?? "");
  if (!/^[A-Za-z0-9._/-]{1,32}$/.test(code) || !name || name.length > 120 || !["asset", "liability", "equity", "income", "expense"].includes(type)) redirect(`/workspace/finance/ledger?account_edit=${accountId}&account_error=invalid`);
  const { error } = await supabase.from("chart_of_accounts").update({ account_code: code, name, account_type: type }).eq("id", accountId).eq("workspace_id", access.workspaceId);
  if (error) redirect(`/workspace/finance/ledger?account_edit=${accountId}&account_error=${error.code === "23505" ? "duplicate" : "save"}`);
  revalidatePath("/workspace/finance/ledger");
  redirect("/workspace/finance/ledger?account_saved=updated");
}

async function deleteAccount(accountId: string) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  const { data, error } = await supabase.from("chart_of_accounts").delete().eq("id", accountId).eq("workspace_id", access.workspaceId).select("id").maybeSingle();
  if (error || !data) redirect("/workspace/finance/ledger?account_error=used");
  revalidatePath("/workspace/finance/ledger");
  redirect("/workspace/finance/ledger?account_saved=deleted");
}

export default async function FinanceLedgerPage({ searchParams }: { searchParams: Promise<{ edit?: string; account_edit?: string; q?: string; status?: string; account?: string; from?: string; to?: string; page?: string; journal_error?: string; journal_saved?: string; account_error?: string; account_saved?: string }> }) {
  const params = await searchParams;
  const { edit, account_edit: accountEdit, journal_error: journalError, journal_saved: journalSaved } = params;
  const accountError = ({ invalid: "Enter a valid account code and a name of 120 characters or fewer.", duplicate: "That account code is already used in this workspace.", used: "This account could not be deleted. It may have journal history; deactivate it to preserve the ledger." , save: "The account could not be saved. Refresh the page and try again." } as Record<string, string>)[String(params.account_error ?? "")];
  const accountNotice = ({ created: "Account added.", updated: "Account updated.", deleted: "Unused account deleted.", deactivated: "Account deactivated.", reactivated: "Account reactivated." } as Record<string, string>)[String(params.account_saved ?? "")];
  const page = Math.max(1, Math.min(5000, Number(params.page) || 1));
  const queryText = String(params.q ?? "").replace(/[^\p{L}\p{N} \-]/gu, "").trim().slice(0, 80);
  const statusFilter = ["draft", "posted", "reversed"].includes(String(params.status)) ? String(params.status) : "";
  const accountFilter = String(params.account ?? "");
  const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.from ?? "")) ? String(params.from) : "";
  const toDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.to ?? "")) ? String(params.to) : "";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const { workspaceId, permissions } = access;
  const canManage = permissions.has("finance.create");
  const canPost = permissions.has("finance.approve");
  const entriesQuery = workspaceId ? supabase.from("journal_entries").select("id,entry_number,entry_date,memo,status,journal_entry_lines(id,account_id,description,debit,credit,accounts:chart_of_accounts(account_code,name))").eq("workspace_id", workspaceId) : null;
  if (entriesQuery && statusFilter) entriesQuery.eq("status", statusFilter);
  if (entriesQuery && fromDate) entriesQuery.gte("entry_date", fromDate);
  if (entriesQuery && toDate) entriesQuery.lte("entry_date", toDate);
  if (entriesQuery && queryText) entriesQuery.or(`memo.ilike.%${queryText}%,entry_number.ilike.%${queryText}%`);
  const [{ data: accounts }, { data: entries }, { data: ledgerLines }] = workspaceId ? await Promise.all([
    supabase.from("chart_of_accounts").select("id,account_code,name,account_type,is_active").eq("workspace_id", workspaceId).order("account_code"),
    entriesQuery!.order("entry_date", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    accountFilter ? supabase.from("journal_entry_lines").select("id,description,debit,credit,journal_entries!inner(id,entry_number,entry_date,memo,status,workspace_id)").eq("account_id", accountFilter).eq("journal_entries.workspace_id", workspaceId).eq("journal_entries.status", "posted").gte("journal_entries.entry_date", fromDate || "0001-01-01").lte("journal_entries.entry_date", toDate || "9999-12-31").order("created_at", { ascending: true }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : Promise.resolve({ data: [] }),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const accountRows = accounts ?? [];
  const accountOptions = accountRows.filter((account) => account.is_active);
  const pageEdit = entries?.find((entry) => entry.id === edit && entry.status === "draft");
  const currentEdit = edit && !pageEdit && workspaceId ? (await supabase.from("journal_entries").select("id,entry_number,entry_date,memo,status,journal_entry_lines(id,account_id,description,debit,credit,accounts:chart_of_accounts(account_code,name))").eq("id", edit).eq("workspace_id", workspaceId).eq("status", "draft").maybeSingle()).data : pageEdit;
  const currentAccountEdit = accountRows.find((account) => account.id === accountEdit);
  const canRead = permissions.has("finance.read");
  const journalNotice = journalError === "invalid"
    ? "Check the journal title, date, accounts, and line amounts, then try again."
    : journalError === "unbalanced"
      ? "Total debits and credits must match before the journal can be saved."
    : journalError === "save"
      ? "The journal was not saved. Confirm the draft and active accounts are still available, then retry."
      : journalSaved
        ? "Journal draft saved."
        : null;
  const initialJournalLines: JournalEntryLineInput[] = (currentEdit?.journal_entry_lines ?? []).map((line) => ({
    accountId: line.account_id,
    description: line.description ?? "",
    debit: Number(line.debit) > 0 ? String(line.debit) : "",
    credit: Number(line.credit) > 0 ? String(line.credit) : "",
  }));

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · accounting</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Journal & general ledger</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Enter balanced ETB transactions, review drafts, and post approved entries. Posted records are locked to preserve the audit trail.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)]">← Finance dashboard</Link></div>
  {!workspaceId || !canRead ? <Card className="mt-8 p-6">Finance ledger access is required.</Card> : <>
    {journalNotice ? <p role={journalError ? "alert" : "status"} className={`mt-5 rounded-lg border px-4 py-3 text-sm ${journalError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{journalNotice}</p> : null}
    {accountError ? <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{accountError}</p> : null}{accountNotice ? <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{accountNotice}</p> : null}
    {canManage ? <Card className="mt-7 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">{currentEdit ? "Edit draft journal entry" : "New journal entry"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Add one debit or credit per line. You can include several accounts; total debits must equal total credits.</p>{accountOptions.length < 2 ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Create at least two active accounts in the chart of accounts below before entering a journal.</p> : <JournalEntryForm action={saveEntry.bind(null, currentEdit?.id ?? null)} accounts={accountOptions.map((account) => ({ id: account.id, code: account.account_code, name: account.name }))} initialLines={initialJournalLines} entryDate={currentEdit?.entry_date ?? new Date().toISOString().slice(0, 10)} memo={currentEdit?.memo ?? ""} submitLabel={currentEdit ? "Save draft changes" : "Save as draft"} cancelHref={currentEdit ? "/workspace/finance/ledger" : undefined}/>}</Card> : null}
    {canManage ? <Card className="mt-6 p-5"><h2 className="font-semibold text-[var(--betanor-navy)]">Chart of accounts</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">The Ethiopia starter chart is an editable operating template, not an official statutory chart. Align codes and reporting framework with your accountant. No opening balances are included. Deactivate accounts that should no longer be used; accounts with journal history are retained.</p><form action={createAccount} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Account code" name="accountCode" required placeholder="Code, e.g. 1010"/><Input aria-label="Account name" name="accountName" required placeholder="Account name"/><select aria-label="Account type" name="accountType" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Account type</option>{["asset","liability","equity","income","expense"].map((x) => <option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select><Button type="submit">Add account</Button></form>{currentAccountEdit ? <form action={updateAccount.bind(null, currentAccountEdit.id)} className="mt-4 grid gap-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Edit account code" name="accountCode" required defaultValue={currentAccountEdit.account_code}/><Input aria-label="Edit account name" name="accountName" required defaultValue={currentAccountEdit.name}/><select aria-label="Edit account type" name="accountType" defaultValue={currentAccountEdit.account_type} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm">{["asset","liability","equity","income","expense"].map((x) => <option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select><div className="flex gap-2"><Button type="submit">Save account</Button><Link href="/workspace/finance/ledger" className="rounded-lg border px-3 py-2 text-sm">Cancel</Link></div></form> : null}<div className="mt-4 grid gap-2 md:grid-cols-2">{accountRows.map((a) => <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2"><p className="text-sm"><span className="font-semibold text-[var(--betanor-navy)]">{a.account_code} · {a.name}</span><span className="ml-2 text-xs text-[var(--betanor-muted)]">{a.account_type}{!a.is_active ? " · inactive" : ""}</span></p><div className="flex items-center gap-3"><Link href={`/workspace/finance/ledger?account_edit=${a.id}`} className="text-xs font-semibold text-[var(--betanor-blue)]">Edit</Link><form action={toggleAccount.bind(null,a.id,a.is_active)}><button className="text-xs font-semibold text-[var(--betanor-blue)]">{a.is_active ? "Deactivate" : "Reactivate"}</button></form><ConfirmActionButton action={deleteAccount.bind(null,a.id)} confirmation="Delete this account only if it has no journal history?" className="text-xs font-semibold text-rose-700">Delete if unused</ConfirmActionButton></div></div>)}</div></Card> : null}
    <Card className="mt-6 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">Journal register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Search, filter by status and accounting period, then open a record to review its lines. Drafts can be edited or removed. Posted entries are immutable.</p><form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6"><Input aria-label="Search journals" name="q" defaultValue={queryText} placeholder="Journal number or memo"/><select aria-label="Journal status" name="status" defaultValue={statusFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">All statuses</option>{["draft","posted","reversed"].map((x)=><option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select><Input aria-label="From date" type="date" name="from" defaultValue={fromDate}/><Input aria-label="To date" type="date" name="to" defaultValue={toDate}/><select aria-label="Account ledger" name="account" defaultValue={accountFilter} className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">No account ledger</option>{accountRows.map((a)=><option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select><Button type="submit" variant="outline">Apply filters</Button></form></div>{entries?.length ? <div className="divide-y divide-[var(--betanor-border)]">{entries.slice(0,PAGE_SIZE).map((entry) => { const lines = entry.journal_entry_lines ?? []; const debit = lines.reduce((s,l)=>s+Number(l.debit),0); const credit = lines.reduce((s,l)=>s+Number(l.credit),0); return <details key={entry.id} className="group px-5 py-4"><summary className="flex cursor-pointer list-none flex-col justify-between gap-3 sm:flex-row sm:items-center"><span><span className="text-sm font-semibold text-[var(--betanor-navy)]">{entry.entry_number} · {entry.memo}</span><Badge className="ml-2" tone={entry.status === "posted" ? "success" : "draft"}>{entry.status}</Badge><span className="mt-1 block text-xs text-[var(--betanor-muted)]">Accounting date: {entry.entry_date}</span></span><span className="flex flex-wrap items-center gap-2"><span className="mr-2 text-xs text-[var(--betanor-muted)]">Dr {formatEtb(debit)} · Cr {formatEtb(credit)}</span>{entry.status === "draft" && canManage ? <><Link className="rounded-md border px-3 py-2 text-xs font-semibold" href={`/workspace/finance/ledger?edit=${entry.id}`}>Edit</Link><ConfirmActionButton action={deleteEntry.bind(null,entry.id)} confirmation="Permanently delete this draft journal and its draft lines? This cannot be undone." className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</ConfirmActionButton></> : null}{entry.status === "draft" && canPost ? <form action={postEntry.bind(null,entry.id)}><Button size="sm">Post entry</Button></form> : null}</span></summary><div className="mt-3 space-y-1 border-t pt-3">{lines.map((line) => { const account = Array.isArray(line.accounts) ? line.accounts[0] : line.accounts; return <p key={line.id} className="text-xs text-[var(--betanor-muted)]">{account?.account_code} · {account?.name}<span className="ml-3 font-medium text-[var(--betanor-navy)]">{Number(line.debit)>0 ? `Dr ${formatEtb(line.debit)}` : `Cr ${formatEtb(line.credit)}`}</span></p>; })}</div></details>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No journal entries match these filters.</p>}{accountFilter ? <div className="border-t bg-blue-50/50 px-5 py-4"><h3 className="font-semibold text-[var(--betanor-navy)]">Posted account movements</h3><p className="mt-1 text-xs text-[var(--betanor-muted)]">Showing {fromDate || "all dates"} to {toDate || "today and earlier"}. Amounts remain in ETB; opening balances are not inferred.</p>{ledgerLines?.length ? <div className="mt-3 space-y-2">{ledgerLines.map((line) => { const entry = Array.isArray(line.journal_entries) ? line.journal_entries[0] : line.journal_entries; return <div key={line.id} className="flex flex-wrap justify-between gap-2 border-t border-blue-100 pt-2 text-xs"><span>{entry?.entry_date} · {entry?.entry_number} · {entry?.memo}</span><span>{Number(line.debit)>0 ? `Dr ${formatEtb(line.debit)}` : `Cr ${formatEtb(line.credit)}`}</span></div>; })}</div> : <p className="mt-3 text-sm text-[var(--betanor-muted)]">No posted lines exist for this account in this period.</p>}</div> : null}<PageControls page={page} hasPrevious={page>1} hasNext={(entries?.length ?? 0)>PAGE_SIZE} hrefForPage={(next)=>{const q=new URLSearchParams();if(queryText)q.set("q",queryText);if(statusFilter)q.set("status",statusFilter);if(fromDate)q.set("from",fromDate);if(toDate)q.set("to",toDate);if(accountFilter)q.set("account",accountFilter);q.set("page",String(next));return `/workspace/finance/ledger?${q.toString()}`;}} label="Journal page"/></Card>
  </>}</main>;
}
