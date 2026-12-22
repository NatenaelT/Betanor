import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

export default async function TenderReportsPage() {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) redirect("/workspace");
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 86400000);
  const base = () => supabase.from("tenders").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId!);
  const [drafts, active, submitted, awarded, unsuccessful, archived, dueSoon, upcoming] = await Promise.all([
    base().in("status", ["DRAFT", "GO_NO_GO"]).is("archived_at", null),
    base().in("status", ["IN_PROGRESS", "READY_FOR_SUBMISSION"]).is("archived_at", null),
    base().in("status", ["SUBMITTED", "UNDER_EVALUATION"]).is("archived_at", null),
    base().eq("status", "AWARDED").is("archived_at", null),
    base().in("status", ["LOST", "CANCELLED"]).is("archived_at", null),
    base().not("archived_at", "is", null),
    base().gt("submission_deadline", now.toISOString()).lte("submission_deadline", nextWeek.toISOString()).is("archived_at", null).not("status", "in", '("DRAFT","SUBMITTED","UNDER_EVALUATION","AWARDED","LOST","CANCELLED")'),
    supabase.from("tenders").select("id,title,reference_number,procuring_organization,submission_deadline,status").eq("workspace_id", access.workspaceId).gt("submission_deadline", now.toISOString()).lte("submission_deadline", nextWeek.toISOString()).is("archived_at", null).not("status", "in", '("DRAFT","SUBMITTED","UNDER_EVALUATION","AWARDED","LOST","CANCELLED")').order("submission_deadline").limit(12),
  ]);
  const metrics = [["Draft Tenders", drafts.count ?? 0, "drafts"], ["Active", active.count ?? 0, "active"], ["Submitted", submitted.count ?? 0, "submitted"], ["Awarded", awarded.count ?? 0, "awarded"], ["Unsuccessful", unsuccessful.count ?? 0, "unsuccessful"], ["Archived", archived.count ?? 0, "archived"]] as const;
  return <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-9"><Link href="/workspace/tenders" className="text-sm font-semibold text-[var(--betanor-blue)]">← Tender workspace</Link><p className="mt-5 text-xs font-semibold uppercase tracking-wider text-[var(--betanor-blue)]">Tender reporting</p><h1 className="mt-2 text-3xl font-semibold text-[var(--betanor-navy)]">Tender pipeline report</h1><p className="mt-2 text-sm text-[var(--betanor-muted)]">Current workspace totals and active submission deadlines for the next seven days.</p><section className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{metrics.map(([label, count, view]) => <Link key={label} href={`/workspace/tenders?view=${view}`}><Card className="h-full p-4 transition hover:border-[var(--betanor-gold)] sm:p-5"><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">{label}</p><p className="mt-2 text-3xl font-bold text-[var(--betanor-navy)]">{count}</p><span className="mt-2 inline-block text-xs font-semibold text-[var(--betanor-blue)]">Open register →</span></Card></Link>)}</section><Card className="mt-5 overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--betanor-border)] px-4 py-4 sm:px-5"><div><h2 className="font-semibold text-[var(--betanor-navy)]">Deadlines in the next seven days</h2><p className="mt-1 text-xs text-[var(--betanor-muted)]">{dueSoon.count ?? 0} active tenders · reminder system sends at 48 hours</p></div><Badge tone="warning">Next 7 days</Badge></div>{upcoming.data?.length ? <div className="divide-y divide-[var(--betanor-border)]">{upcoming.data.map((tender) => <Link key={tender.id} href={`/workspace/tenders/${tender.id}`} className="grid gap-2 px-4 py-3 hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5"><span className="min-w-0"><strong className="block break-words text-sm text-[var(--betanor-navy)]">{tender.title}</strong><span className="mt-1 block break-words text-xs text-[var(--betanor-muted)]">{tender.reference_number} · {tender.procuring_organization || "Organization not recorded"}</span></span><span className="text-xs font-semibold text-[var(--betanor-navy)]">{new Date(tender.submission_deadline!).toLocaleString("en-ET", { timeZone: "Africa/Addis_Ababa", dateStyle: "medium", timeStyle: "short" })}</span></Link>)}</div> : <p className="px-5 py-10 text-center text-sm text-[var(--betanor-muted)]">No active tender deadlines fall in the next seven days.</p>}</Card></main>;
}
