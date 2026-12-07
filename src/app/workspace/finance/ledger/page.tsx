import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { JournalEntryForm, type JournalEntryLineInput } from "@/components/finance/journal-entry-form";
import { formatEtb } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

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
  const { error } = await supabase.from("journal_entries").update({ status: "posted", posted_by: access.userId }).eq("id", entryId).eq("workspace_id", access.workspaceId).eq("status", "draft");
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
  if (!code || !name || !["asset", "liability", "equity", "income", "expense"].includes(type)) return;
  await supabase.from("chart_of_accounts").insert({ workspace_id: access.workspaceId, account_code: code, name, account_type: type, is_active: true });
  revalidatePath("/workspace/finance/ledger");
}

async function toggleAccount(accountId: string, isActive: boolean) {
  "use server";
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.permissions.has("finance.create")) return;
  await supabase.from("chart_of_accounts").update({ is_active: !isActive }).eq("id", accountId).eq("workspace_id", access.workspaceId);
  revalidatePath("/workspace/finance/ledger");
}

export default async function FinanceLedgerPage({ searchParams }: { searchParams: Promise<{ edit?: string; journal_error?: string; journal_saved?: string }> }) {
  const { edit, journal_error: journalError, journal_saved: journalSaved } = await searchParams;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const { workspaceId, permissions } = access;
  const canManage = permissions.has("finance.create");
  const canPost = permissions.has("finance.approve");
  const [{ data: accounts }, { data: entries }] = workspaceId ? await Promise.all([
    supabase.from("chart_of_accounts").select("id,account_code,name,account_type,is_active").eq("workspace_id", workspaceId).order("account_code"),
    supabase.from("journal_entries").select("id,entry_number,entry_date,memo,status,journal_entry_lines(id,account_id,description,debit,credit,accounts:chart_of_accounts(account_code,name))").eq("workspace_id", workspaceId).order("entry_date", { ascending: false }).limit(200),
  ]) : [{ data: [] }, { data: [] }];
  const accountRows = accounts ?? [];
  const accountOptions = accountRows.filter((account) => account.is_active);
  const currentEdit = entries?.find((entry) => entry.id === edit && entry.status === "draft");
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
    {canManage ? <Card className="mt-7 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">{currentEdit ? "Edit draft journal entry" : "New journal entry"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Add one debit or credit per line. You can include several accounts; total debits must equal total credits.</p>{accountOptions.length < 2 ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Create at least two active accounts in the chart of accounts below before entering a journal.</p> : <JournalEntryForm action={saveEntry.bind(null, currentEdit?.id ?? null)} accounts={accountOptions.map((account) => ({ id: account.id, code: account.account_code, name: account.name }))} initialLines={initialJournalLines} entryDate={currentEdit?.entry_date ?? new Date().toISOString().slice(0, 10)} memo={currentEdit?.memo ?? ""} submitLabel={currentEdit ? "Save draft changes" : "Save as draft"} cancelHref={currentEdit ? "/workspace/finance/ledger" : undefined}/>}</Card> : null}
    {canManage ? <Card className="mt-6 p-5"><h2 className="font-semibold text-[var(--betanor-navy)]">Chart of accounts</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Use your approved account codes. Deactivate accounts that should no longer be used; accounts with history are retained.</p><form action={createAccount} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Account code" name="accountCode" required placeholder="Code, e.g. 1010"/><Input aria-label="Account name" name="accountName" required placeholder="Account name"/><select aria-label="Account type" name="accountType" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Account type</option>{["asset","liability","equity","income","expense"].map((x) => <option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select><Button type="submit">Add account</Button></form><div className="mt-4 grid gap-2 md:grid-cols-2">{accountRows.map((a) => <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2"><p className="text-sm"><span className="font-semibold text-[var(--betanor-navy)]">{a.account_code} · {a.name}</span><span className="ml-2 text-xs text-[var(--betanor-muted)]">{a.account_type}{!a.is_active ? " · inactive" : ""}</span></p><form action={toggleAccount.bind(null,a.id,a.is_active)}><button className="text-xs font-semibold text-[var(--betanor-blue)]">{a.is_active ? "Deactivate" : "Reactivate"}</button></form></div>)}</div></Card> : null}
    <Card className="mt-6 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">Journal register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Drafts can be edited or removed. Posted entries are immutable.</p></div>{entries?.length ? <div className="divide-y divide-[var(--betanor-border)]">{entries.map((entry) => { const lines = entry.journal_entry_lines ?? []; const debit = lines.reduce((s,l)=>s+Number(l.debit),0); const credit = lines.reduce((s,l)=>s+Number(l.credit),0); return <div key={entry.id} className="px-5 py-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{entry.entry_number} · {entry.memo} <Badge tone={entry.status === "posted" ? "success" : "draft"}>{entry.status}</Badge></p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Accounting date: {entry.entry_date}</p><div className="mt-3 space-y-1">{lines.map((line) => { const account = Array.isArray(line.accounts) ? line.accounts[0] : line.accounts; return <p key={line.id} className="text-xs text-[var(--betanor-muted)]">{account?.account_code} · {account?.name}<span className="ml-3 font-medium text-[var(--betanor-navy)]">{Number(line.debit)>0 ? `Dr ${formatEtb(line.debit)}` : `Cr ${formatEtb(line.credit)}`}</span></p>; })}</div></div><div className="flex flex-wrap items-center gap-2"><p className="mr-2 text-xs text-[var(--betanor-muted)]">Dr {formatEtb(debit)} · Cr {formatEtb(credit)}</p>{entry.status === "draft" && canManage ? <><Link className="rounded-md border px-3 py-2 text-xs font-semibold" href={`/workspace/finance/ledger?edit=${entry.id}`}>Edit</Link><form action={deleteEntry.bind(null,entry.id)}><button className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</button></form></> : null}{entry.status === "draft" && canPost ? <form action={postEntry.bind(null,entry.id)}><Button size="sm">Post entry</Button></form> : null}</div></div></div>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No journal entries yet. Add accounts, then enter a balanced transaction above.</p>}</Card>
  </>}</main>;
}
