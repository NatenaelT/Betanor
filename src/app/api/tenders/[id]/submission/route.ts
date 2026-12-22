import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";
const methods = new Set(["Email", "Physical delivery", "External portal"]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.userId || !access.permissions.has("tender.submit")) return NextResponse.json({ error: "Tender submission permission is required." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const method = typeof body.method === "string" && methods.has(body.method) ? body.method : "";
  if (!method) return NextResponse.json({ error: "Choose a valid submission method." }, { status: 422 });
  const place = typeof body.place === "string" ? body.place.trim().slice(0, 1000) : "";
  const confirmationNumber = typeof body.confirmationNumber === "string" ? body.confirmationNumber.trim().slice(0, 240) : "";
  const requestedDocumentIds = Array.isArray(body.documentIds) ? [...new Set(body.documentIds.filter((value): value is string => typeof value === "string"))].slice(0, 200) : [];
  const [tenderResult, requirementsResult, existingResult, offersResult] = await Promise.all([
    supabase.from("tenders").select("*").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle(),
    supabase.from("tender_requirements").select("*").eq("tender_id", id),
    supabase.from("tender_submissions").select("id").eq("tender_id", id).maybeSingle(),
    supabase.from("tender_offers").select("id,offer_type,version,status,title,content").eq("tender_id", id).order("offer_type"),
  ]);
  const { data: tender } = tenderResult;
  const requirements = requirementsResult.data;
  const existing = existingResult.data;
  const offers = offersResult.data;
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  if (requirementsResult.error || existingResult.error || offersResult.error) return NextResponse.json({ error: "Tender submission records could not be checked." }, { status: 400 });
  if (existing || tender.status === "SUBMITTED") return NextResponse.json({ error: "This tender already has a final submission." }, { status: 409 });
  if (tender.archived_at || tender.decision_status !== "GO" || ["DRAFT", "GO_NO_GO", "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED"].includes(tender.status)) return NextResponse.json({ error: "Only an active GO tender can be submitted." }, { status: 409 });
  const missing = (requirements ?? []).filter((item) => item.is_mandatory && !item.is_complete);
  if (missing.length) return NextResponse.json({ error: `Complete: ${missing.map((item) => item.title).join(", ")}` }, { status: 422 });
  const selectedItems = (requirements ?? []).filter((item) => requestedDocumentIds.includes(item.id));
  if (selectedItems.length !== requestedDocumentIds.length) return NextResponse.json({ error: "One or more selected files do not belong to this tender." }, { status: 422 });
  if (selectedItems.some((item) => !item.attachment_path || item.review_status !== "APPROVED")) return NextResponse.json({ error: "Only attached checklist files approved by an authorized reviewer can be included." }, { status: 422 });
  if ((offers ?? []).some((offer) => offer.status !== "APPROVED")) return NextResponse.json({ error: "Every saved technical or financial offer must be approved before final submission." }, { status: 422 });

  let emailMessageId: string | null = null;
  if (method === "Email") {
    const { data: links } = await supabase.from("email_message_links").select("email_message_id").eq("module", "tenders").eq("record_id", id).limit(100);
    const ids = (links ?? []).map((link) => link.email_message_id);
    if (!ids.length) return NextResponse.json({ error: "Send the tender email from the linked mailbox before recording an email submission." }, { status: 422 });
    const { data: emails } = await supabase.from("email_messages").select("id,status").eq("workspace_id", access.workspaceId).in("id", ids).eq("status", "SENT").order("sent_at", { ascending: false }).limit(1);
    if (!emails?.length) return NextResponse.json({ error: "No sent email linked to this tender was found. Compose and send it from the tender email link first." }, { status: 422 });
    emailMessageId = emails[0].id;
  }

  const offerSnapshot = (offers ?? []).filter((offer) => offer.offer_type !== "FINANCIAL" || access.permissions.has("tender.view_financial_offer"));
  const technicalOffer = offerSnapshot.find((offer) => offer.offer_type === "TECHNICAL");
  const financialOffer = offerSnapshot.find((offer) => offer.offer_type === "FINANCIAL");
  const guaranteeReference = typeof body.guaranteeReference === "string" ? body.guaranteeReference.trim().slice(0, 240) : "";
  const snapshot = {
    tender,
    requirements: (requirements ?? []).map((item) => ({ ...item, included_in_package: requestedDocumentIds.includes(item.id) })),
    selected_document_ids: requestedDocumentIds,
    offers: offerSnapshot,
    submission: { method, place, confirmation_number: confirmationNumber, email_message_id: emailMessageId, guarantee_reference: guaranteeReference },
    captured_at: new Date().toISOString(),
  };
  const { data: submission, error } = await supabase.rpc("finalize_tender_submission", {
    p_tender_id: id,
    p_submission_method: method,
    p_portal_or_location: place || null,
    p_confirmation_number: confirmationNumber || null,
    p_technical_proposal_version: technicalOffer ? String(technicalOffer.version) : null,
    p_financial_proposal_version: financialOffer ? String(financialOffer.version) : null,
    p_guarantee_reference: guaranteeReference || null,
    p_email_message_id: emailMessageId,
    p_snapshot: snapshot,
  });
  if (error || !submission) return NextResponse.json({ error: error?.message || "The final submission could not be recorded." }, { status: 400 });
  return NextResponse.json({ submission }, { status: 201 });
}
