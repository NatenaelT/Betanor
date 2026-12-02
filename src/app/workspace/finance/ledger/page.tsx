import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldLabel, Input } from "@/components/ui/input";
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
  const debitAccount = String(data.get("debitAccount") ?? "");
  const creditAccount = String(data.get("creditAccount") ?? "");
  const amount = Number(data.get("amount") ?? 0);
  const detail = String(data.get("description") ?? "").trim();
  if (!memo || !entryDate || !debitAccount || !creditAccount || debitAccount === creditAccount || !Number.isFinite(amount) || amount <= 0 || !/^[0-9]+(\.[0-9]{1,2})?$/.test(String(data.get("amount") ?? ""))) return;
  const { data: accounts } = await supabase.from("chart_of_accounts").select("id").eq("workspace_id", access.workspaceId).eq("is_active", true).in("id", [debitAccount, creditAccount]);
  if ((accounts ?? []).length !== 2) return;
  let id = entryId;
  if (entryId) {
    const { data: existing, error } = await supabase.from("journal_entries").update({ memo, entry_date: entryDate }).eq("id", entryId).eq("workspace_id", access.workspaceId).eq("status", "draft").select("id").maybeSingle();
    if (error || !existing) return;
    id = existing.id;
    const { error: deleteError } = await supabase.from("journal_entry_lines").delete().eq("journal_entry_id", id);
    if (deleteError) return;
  } else {
    const entryNumber = `JE-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
    const { data: created, error } = await supabase.from("journal_entries").insert({ workspace_id: access.workspaceId, entry_number: entryNumber, entry_date: entryDate, memo, created_by: access.userId, status: "draft" }).select("id").single();
    if (error || !created) return;
    id = created.id;
  }
  const { error: linesError } = await supabase.from("journal_entry_lines").insert([
    { journal_entry_id: id, account_id: debitAccount, description: detail || memo, debit: amount, credit: 0, currency_code: "ETB" },
    { journal_entry_id: id, account_id: creditAccount, description: detail || memo, debit: 0, credit: amount, currency_code: "ETB" },
  ]);
  if (linesError) return;
  revalidatePath("/workspace/finance/ledger");
  revalidatePath("/workspace/finance");
  redirect("/workspace/finance/ledger");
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

export default async function FinanceLedgerPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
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
  const debitLine = currentEdit?.journal_entry_lines?.find((line) => Number(line.debit) > 0);
  const creditLine = currentEdit?.journal_entry_lines?.find((line) => Number(line.credit) > 0);
  const canRead = permissions.has("finance.read");

  return <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold tracking-[0.14em] text-[var(--betanor-blue)] uppercase">Finance · accounting</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Journal & general ledger</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Enter balanced ETB transactions, review drafts, and post approved entries. Posted records are locked to preserve the audit trail.</p></div><Link href="/workspace/finance" className="text-sm font-semibold text-[var(--betanor-blue)]">← Finance dashboard</Link></div>
  {!workspaceId || !canRead ? <Card className="mt-8 p-6">Finance ledger access is required.</Card> : <>
    {canManage ? <Card className="mt-7 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--betanor-navy)]">{currentEdit ? "Edit draft journal entry" : "New journal entry"}</h2><p className="mt-1 text-sm text-[var(--betanor-muted)]">Enter one debit and one matching credit. The entry must balance before it can be posted.</p>{accountOptions.length < 2 ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Create at least two active accounts in the chart of accounts below before entering a journal.</p> : <form action={saveEntry.bind(null, currentEdit?.id ?? null)} className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4"><div className="xl:col-span-2"><FieldLabel htmlFor="journal-memo">Transaction title</FieldLabel><Input id="journal-memo" name="memo" required defaultValue={currentEdit?.memo ?? ""} placeholder="For example: monthly office rent"/></div><div><FieldLabel htmlFor="journal-date">Accounting date</FieldLabel><Input id="journal-date" name="entryDate" required type="date" defaultValue={currentEdit?.entry_date ?? new Date().toISOString().slice(0, 10)}/></div><div><FieldLabel htmlFor="journal-amount">Amount (ETB)</FieldLabel><Input id="journal-amount" name="amount" min="0.01" step="0.01" required type="number" defaultValue={debitLine?.debit ?? creditLine?.credit ?? ""}/></div><div><FieldLabel htmlFor="journal-debit">Debit account</FieldLabel><select id="journal-debit" name="debitAccount" required defaultValue={debitLine?.account_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Choose account</option>{accountOptions.map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></div><div><FieldLabel htmlFor="journal-credit">Credit account</FieldLabel><select id="journal-credit" name="creditAccount" required defaultValue={creditLine?.account_id ?? ""} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Choose account</option>{accountOptions.map((a) => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}</select></div><div><FieldLabel htmlFor="journal-description">Line note (optional)</FieldLabel><Input id="journal-description" name="description" defaultValue={debitLine?.description ?? ""} placeholder="Receipt, reference, or context"/></div><div className="flex items-end"><Button type="submit">{currentEdit ? "Save draft changes" : "Save as draft"}</Button>{currentEdit ? <Link className="ml-3 text-sm text-[var(--betanor-muted)]" href="/workspace/finance/ledger">Cancel</Link> : null}</div></form>}</Card> : null}
    {canManage ? <Card className="mt-6 p-5"><h2 className="font-semibold text-[var(--betanor-navy)]">Chart of accounts</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Use your approved account codes. Deactivate accounts that should no longer be used; accounts with history are retained.</p><form action={createAccount} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Account code" name="accountCode" required placeholder="Code, e.g. 1010"/><Input aria-label="Account name" name="accountName" required placeholder="Account name"/><select aria-label="Account type" name="accountType" required className="min-h-10 rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm"><option value="">Account type</option>{["asset","liability","equity","income","expense"].map((x) => <option key={x} value={x}>{x[0].toUpperCase()+x.slice(1)}</option>)}</select><Button type="submit">Add account</Button></form><div className="mt-4 grid gap-2 md:grid-cols-2">{accountRows.map((a) => <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2"><p className="text-sm"><span className="font-semibold text-[var(--betanor-navy)]">{a.account_code} · {a.name}</span><span className="ml-2 text-xs text-[var(--betanor-muted)]">{a.account_type}{!a.is_active ? " · inactive" : ""}</span></p><form action={toggleAccount.bind(null,a.id,a.is_active)}><button className="text-xs font-semibold text-[var(--betanor-blue)]">{a.is_active ? "Deactivate" : "Reactivate"}</button></form></div>)}</div></Card> : null}
    <Card className="mt-6 overflow-hidden"><div className="border-b border-[var(--betanor-border)] px-5 py-4"><h2 className="font-semibold text-[var(--betanor-navy)]">Journal register</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">Drafts can be edited or removed. Posted entries are immutable.</p></div>{entries?.length ? <div className="divide-y divide-[var(--betanor-border)]">{entries.map((entry) => { const lines = entry.journal_entry_lines ?? []; const debit = lines.reduce((s,l)=>s+Number(l.debit),0); const credit = lines.reduce((s,l)=>s+Number(l.credit),0); return <div key={entry.id} className="px-5 py-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="text-sm font-semibold text-[var(--betanor-navy)]">{entry.entry_number} · {entry.memo} <Badge tone={entry.status === "posted" ? "success" : "draft"}>{entry.status}</Badge></p><p className="mt-1 text-xs text-[var(--betanor-muted)]">Accounting date: {entry.entry_date}</p><div className="mt-3 space-y-1">{lines.map((line) => { const account = Array.isArray(line.accounts) ? line.accounts[0] : line.accounts; return <p key={line.id} className="text-xs text-[var(--betanor-muted)]">{account?.account_code} · {account?.name}<span className="ml-3 font-medium text-[var(--betanor-navy)]">{Number(line.debit)>0 ? `Dr ${formatEtb(line.debit)}` : `Cr ${formatEtb(line.credit)}`}</span></p>; })}</div></div><div className="flex flex-wrap items-center gap-2"><p className="mr-2 text-xs text-[var(--betanor-muted)]">Dr {formatEtb(debit)} · Cr {formatEtb(credit)}</p>{entry.status === "draft" && canManage ? <><Link className="rounded-md border px-3 py-2 text-xs font-semibold" href={`/workspace/finance/ledger?edit=${entry.id}`}>Edit</Link><form action={deleteEntry.bind(null,entry.id)}><button className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Delete</button></form></> : null}{entry.status === "draft" && canPost ? <form action={postEntry.bind(null,entry.id)}><Button size="sm">Post entry</Button></form> : null}</div></div></div>; })}</div> : <p className="px-5 py-10 text-sm text-[var(--betanor-muted)]">No journal entries yet. Add accounts, then enter a balanced transaction above.</p>}</Card>
  </>}</main>;
}
