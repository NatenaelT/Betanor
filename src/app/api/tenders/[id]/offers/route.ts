import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

type OfferType = "TECHNICAL" | "FINANCIAL";
type OfferAction = "save" | "request_review" | "approve" | "request_changes";
type CostItem = { description: string; quantity: number; unit: string; unit_price: number; tax_rate: number };

function clean(value: unknown, max = 5000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validContent(type: OfferType, value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const content = value as Record<string, unknown>;
  if (type === "TECHNICAL") {
    const body = clean(content.body, 100_000);
    const sections = Array.isArray(content.sections) ? content.sections.slice(0, 80).map((item) => clean(item, 400)) : [];
    const templateKey = clean(content.template_key || "blank", 50);
    if (!["blank", "standard", "implementation", "managed_support"].includes(templateKey)) return null;
    return { body, sections, template_key: templateKey };
  }
  const rawItems = Array.isArray(content.items) ? content.items.slice(0, 200) : [];
  const items: CostItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const description = clean(item.description, 500);
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unit_price);
    const taxRate = Number(item.tax_rate ?? 0);
    if (!description || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000
      || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000
      || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) return null;
    items.push({ description, quantity, unit: clean(item.unit, 40), unit_price: unitPrice, tax_rate: taxRate });
  }
  const margin = Number(content.profit_margin ?? 0);
  if (!Number.isFinite(margin) || margin < 0 || margin > 100) return null;
  return { items, currency: clean(content.currency, 3).toUpperCase() || "ETB", profit_margin: margin, notes: clean(content.notes, 20_000) };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || (!access.permissions.has("tender.read") && !access.permissions.has("tender.view_all"))) {
    return NextResponse.json({ error: "Tender access is required." }, { status: 403 });
  }
  const { data: tender } = await supabase.from("tenders").select("id").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const { data, error } = await supabase.from("tender_offers").select("id,tender_id,offer_type,title,version,content,status,review_note,created_by,updated_by,submitted_for_review_at,reviewed_by,reviewed_at,created_at,updated_at").eq("tender_id", id).order("offer_type");
  if (error) return NextResponse.json({ error: "Tender offers could not be loaded." }, { status: 400 });
  const offers = data ?? [];
  const ids = offers.map((offer) => offer.id);
  const { data: versions } = ids.length
    ? await supabase.from("tender_offer_versions").select("id,offer_id,version,title,status,created_by,created_at").in("offer_id", ids).order("version", { ascending: false })
    : { data: [] as Array<{ id: string; offer_id: string; version: number; title: string; status: string; created_by: string; created_at: string }> };
  return NextResponse.json({ offers, versions: versions ?? [] });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.userId) return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
  const { data: tender } = await supabase.from("tenders").select("id,status,archived_at").eq("id", id).eq("workspace_id", access.workspaceId).maybeSingle();
  if (!tender) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  if (tender.archived_at || ["SUBMITTED", "UNDER_EVALUATION", "AWARDED", "LOST", "CANCELLED"].includes(tender.status)) return NextResponse.json({ error: "This tender is locked for changes." }, { status: 409 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const type = body.type === "TECHNICAL" || body.type === "FINANCIAL" ? body.type : null;
  const action = body.action as OfferAction;
  if (!type) return NextResponse.json({ error: "Choose a technical or financial offer." }, { status: 422 });
  if (type === "FINANCIAL" && !access.permissions.has("tender.view_financial_offer")) return NextResponse.json({ error: "Financial offer access is required." }, { status: 403 });
  if (action === "save" || action === "request_review") {
    if (!access.permissions.has("tender.edit")) return NextResponse.json({ error: "Tender edit permission is required." }, { status: 403 });
  } else if (action === "approve" || action === "request_changes") {
    if (!access.permissions.has("tender.offer_review")) return NextResponse.json({ error: "Offer review permission is required." }, { status: 403 });
  } else return NextResponse.json({ error: "Choose a valid offer action." }, { status: 422 });

  const { data: existing } = await supabase.from("tender_offers").select("id,status").eq("tender_id", id).eq("offer_type", type).maybeSingle();
  if (action === "save") {
    const title = clean(body.title, 240);
    const content = validContent(type, body.content);
    if (title.length < 2 || !content) return NextResponse.json({ error: "Enter an offer title and valid content." }, { status: 422 });
    if (existing?.status === "IN_REVIEW") return NextResponse.json({ error: "This offer is under review. Ask a reviewer to request changes before editing." }, { status: 409 });
    const result = existing
      ? await supabase.from("tender_offers").update({ title, content, updated_by: access.userId }).eq("id", existing.id).select("*").single()
      : await supabase.from("tender_offers").insert({ tender_id: id, offer_type: type, title, content, created_by: access.userId, updated_by: access.userId }).select("*").single();
    if (result.error || !result.data) return NextResponse.json({ error: result.error?.message || "Offer could not be saved." }, { status: 400 });
    await supabase.from("tender_activities").insert({ tender_id: id, activity_type: existing ? "OFFER_UPDATED" : "OFFER_CREATED", body: `${type.toLowerCase()} offer saved at version ${result.data.version}.`, actor_id: access.userId, metadata: { offer_id: result.data.id, offer_type: type, version: result.data.version } });
    return NextResponse.json({ offer: result.data });
  }

  if (!existing) return NextResponse.json({ error: "Save this offer before submitting it for review." }, { status: 409 });
  const note = clean(body.note, 2000);
  if (action === "request_changes" && note.length < 3) return NextResponse.json({ error: "Explain what needs to change." }, { status: 422 });
  if (action === "request_review" && !["DRAFT", "CHANGES_REQUESTED"].includes(existing.status)) return NextResponse.json({ error: "Only a draft or returned offer can be submitted for review." }, { status: 409 });
  if ((action === "approve" || action === "request_changes") && existing.status !== "IN_REVIEW") return NextResponse.json({ error: "This offer is not waiting for review." }, { status: 409 });
  const patch = action === "request_review"
    ? { status: "IN_REVIEW", submitted_for_review_at: new Date().toISOString(), updated_by: access.userId }
    : { status: action === "approve" ? "APPROVED" : "CHANGES_REQUESTED", review_note: note || null, updated_by: access.userId };
  const { data: offer, error } = await supabase.from("tender_offers").update(patch).eq("id", existing.id).select("*").single();
  if (error || !offer) return NextResponse.json({ error: error?.message || "Offer status could not be updated." }, { status: 400 });
  const event = action === "request_review" ? "OFFER_SUBMITTED_FOR_REVIEW" : action === "approve" ? "OFFER_APPROVED" : "OFFER_CHANGES_REQUESTED";
  await supabase.from("tender_activities").insert({ tender_id: id, activity_type: event, body: `${type.toLowerCase()} offer: ${offer.status.replaceAll("_", " ")}.${note ? ` ${note}` : ""}`, actor_id: access.userId, metadata: { offer_id: offer.id, offer_type: type, version: offer.version } });
  return NextResponse.json({ offer });
}
