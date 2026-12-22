import { notFound, redirect } from "next/navigation";
import { TenderDetailPanel } from "@/components/tenders/tender-detail-panel";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
export default async function TenderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) redirect("/workspace");
  const canEdit = access.permissions.has("tender.edit");
  const canAssignTasks = canEdit || access.permissions.has("task.assign");
  const [{ data: tender }, { data: requirements }, { data: guarantees }, { data: departments }, { data: links }, { data: activities }, { data: offers }, { data: availableTasks }, { data: finalSubmission }, { data: emailLinks }, { data: staffOptions }] = await Promise.all([
    supabase.from("tenders").select("*").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle(),
    supabase.from("tender_requirements").select("id,title,description,category,is_mandatory,is_complete,attachment_path,attachment_file_name,attachment_mime_type,attachment_size_bytes,assignee_id,due_at,review_status,reviewed_by,reviewed_at").eq("tender_id", id).order("sort_order"),
    supabase.from("tender_guarantees").select("*").eq("tender_id", id).order("expiry_date"),
    canEdit ? supabase.from("departments").select("id,name").eq("workspace_id", access.workspaceId).eq("status", "active").order("name") : Promise.resolve({ data: [] }),
    supabase.from("tender_task_links").select("task_id,task_type").eq("tender_id", id),
    supabase.from("tender_activities").select("id,activity_type,body,actor_id,created_at").eq("tender_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("tender_offers").select("id,tender_id,offer_type,title,version,content,status,review_note,created_by,updated_by,submitted_for_review_at,reviewed_by,reviewed_at,created_at,updated_at").eq("tender_id", id).order("offer_type"),
    canAssignTasks ? supabase.from("tasks").select("id,task_code,title,status,due_on").eq("workspace_id", access.workspaceId).order("due_on", { ascending: true, nullsFirst: false }).limit(100) : Promise.resolve({ data: [] }),
    supabase.from("tender_submissions").select("id,submission_date,submission_time,submission_method,portal_or_location,confirmation_number,technical_proposal_version,financial_proposal_version,guarantee_reference,email_message_id,content_hash,snapshot").eq("tender_id", id).maybeSingle(),
    access.permissions.has("email.read") || access.permissions.has("email.read_all") ? supabase.from("email_message_links").select("email_message_id").eq("workspace_id", access.workspaceId).eq("module", "tenders").eq("record_id", id).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
    canEdit || canAssignTasks ? supabase.from("profiles").select("id,full_name").eq("workspace_id", access.workspaceId).eq("account_type", "staff").eq("is_active", true).order("full_name").limit(200) : Promise.resolve({ data: [] }),
  ]);
  if (!tender) notFound();
  const linkIds = (links ?? []).map((link) => link.task_id);
  const emailIds = (emailLinks ?? []).map((link) => link.email_message_id);
  const [{ data: linkedTaskRows }, { data: offerVersions }, { data: linkedEmails }] = await Promise.all([
    linkIds.length ? supabase.from("tasks").select("id,task_code,title,status,due_on").in("id", linkIds) : Promise.resolve({ data: [] }),
    (offers ?? []).length ? supabase.from("tender_offer_versions").select("id,offer_id,version,title,status,created_at").in("offer_id", (offers ?? []).map((offer) => offer.id)).order("version", { ascending: false }) : Promise.resolve({ data: [] }),
    emailIds.length ? supabase.from("email_messages").select("id,subject,status,sent_at,created_at").eq("workspace_id", access.workspaceId).in("id", emailIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const taskLinkById = new Map((links ?? []).map((link) => [link.task_id, link.task_type]));
  const linkedTasks = (linkedTaskRows ?? []).map((task) => ({ ...task, task_type: taskLinkById.get(task.id) || "OTHER" }));
  return <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
    <TenderDetailPanel
      tender={tender}
      requirements={(requirements ?? []) as never[]}
      guarantees={(guarantees ?? []).map((row) => ({ ...row, amount: Number(row.amount ?? 0) })) as never[]}
      departments={departments ?? []}
      offers={(offers ?? []) as never[]}
      offerVersions={(offerVersions ?? []) as never[]}
      availableTasks={(availableTasks ?? []) as never[]}
      linkedTasks={linkedTasks as never[]}
      activities={(activities ?? []) as never[]}
      staffOptions={(staffOptions ?? []) as never[]}
      linkedEmails={(linkedEmails ?? []) as never[]}
      finalSubmission={finalSubmission as never}
      canEdit={canEdit}
      companyName={access.workspace?.legal_name || access.workspace?.name || "Betanor"}
      canDelete={access.permissions.has("tender.delete")}
      canGuarantee={access.permissions.has("tender.manage_guarantees")}
      canSubmit={access.permissions.has("tender.submit")}
      canReviewOffers={access.permissions.has("tender.offer_review")}
      canViewFinancialOffer={access.permissions.has("tender.view_financial_offer")}
      canAssignTasks={canAssignTasks}
      openEditInitially={query.edit === "1"}
    />
  </main>;
}
