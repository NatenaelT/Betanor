"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

const path = "/workspace/rfqs";
function value(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }

async function rfqManager() {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.userId || !access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has("rfq.write")) redirect(`${path}?error=access`);
  return { supabase, access };
}
function finish() { revalidatePath(path); redirect(`${path}?saved=1`); }

function validEmail(input: string) { return !input || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input); }

async function validateLinks(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string, customerId: string, contactId: string) {
  if (customerId) {
    const { data } = await supabase.from("customers").select("id").eq("id", customerId).eq("workspace_id", workspaceId).is("archived_at", null).maybeSingle();
    if (!data) return false;
  }
  if (contactId) {
    if (!customerId) return false;
    const { data } = await supabase.from("customer_contacts").select("id,customers!inner(workspace_id)").eq("id", contactId).eq("customer_id", customerId).eq("customers.workspace_id", workspaceId).is("archived_at", null).maybeSingle();
    if (!data) return false;
  }
  return true;
}

export async function saveRfq(data: FormData) {
  const { supabase, access } = await rfqManager();
  const id = value(data, "id");
  const customerId = value(data, "customerId");
  const contactId = value(data, "contactId");
  const requesterName = value(data, "requesterName");
  const requesterEmail = value(data, "requesterEmail");
  const organization = value(data, "organization");
  const currencyCode = value(data, "currencyCode").toUpperCase() || "ETB";
  const reference = value(data, "reference");
  if (!requesterName || requesterName.length > 180 || organization.length > 180 || !validEmail(requesterEmail) || !/^[A-Z]{3}$/.test(currencyCode) || !(await validateLinks(supabase, access.workspaceId, customerId, contactId))) redirect(`${path}?error=validation`);
  let submittedItems: Array<{ description: string; quantity: number; unit: string | null; unit_price: number; specifications: Record<string, string> }>;
  try {
    const parsed: unknown = JSON.parse(value(data, "items") || "[]");
    if (!Array.isArray(parsed) || parsed.length > 100) throw new Error("invalid-items");
    submittedItems = parsed.filter((item) => item && typeof item === "object").map((item) => {
      const candidate = item as Record<string, unknown>;
      const description = String(candidate.description ?? "").trim();
      const quantity = Number(candidate.quantity || 1);
      const unitPrice = Number(candidate.unit_price || 0);
      const unit = String(candidate.unit ?? "").trim();
      const specifications = String(candidate.specifications ?? "").trim();
      if (!description && !unit && !specifications && quantity === 1 && unitPrice === 0) return null;
      if (description.length < 2 || description.length > 500 || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000 || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 999999999999.99 || unit.length > 40 || specifications.length > 2000) throw new Error("invalid-items");
      return { description, quantity, unit: unit || null, unit_price: unitPrice, specifications: specifications ? { notes: specifications } : {} as Record<string, string> };
    }).filter((item): item is NonNullable<typeof item> => item !== null);
  } catch {
    redirect(`${path}?error=validation`);
  }
  const fields = {
    customer_id: customerId || null,
    contact_id: contactId || null,
    requester_name: requesterName,
    requester_email: requesterEmail || null,
    requester_phone: value(data, "requesterPhone").slice(0, 80) || null,
    organization: organization || null,
    request_type: value(data, "requestType").slice(0, 100) || null,
    requirements: value(data, "requirements").slice(0, 12000) || null,
    timeline: value(data, "timeline").slice(0, 500) || null,
    currency_code: currencyCode,
  };
  let rfqId = id;
  if (id) {
    const { data: updated, error } = await supabase.from("rfq_requests").update(fields).eq("id", id).eq("workspace_id", access.workspaceId).is("archived_at", null).select("id").maybeSingle();
    if (error || !updated) redirect(`${path}?error=save`);
  } else {
    const year = new Intl.DateTimeFormat("en", { timeZone: "Africa/Addis_Ababa", year: "numeric" }).format(new Date());
    const requestReference = reference || `BTNR-RFQ-${year}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
    const { data: created, error } = await supabase.from("rfq_requests").insert({ ...fields, workspace_id: access.workspaceId, reference: requestReference, status: "draft" }).select("id").maybeSingle();
    if (error || !created) redirect(`${path}?error=save`);
    rfqId = created.id;
  }
  const { error: itemError } = await supabase.rpc("replace_rfq_items", { p_rfq_id: rfqId, p_items: submittedItems });
  if (itemError) redirect(`${path}?error=items`);
  finish();
}

const nextStatus: Record<string, string[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["in_review", "approved", "rejected", "cancelled"],
  in_review: ["approved", "rejected", "cancelled"],
};

export async function updateRfqStatus(data: FormData) {
  const { supabase, access } = await rfqManager();
  const id = value(data, "id");
  const status = value(data, "status");
  if (!id || !["submitted", "in_review", "approved", "rejected", "cancelled"].includes(status)) redirect(`${path}?error=validation`);
  const { data: current } = await supabase.from("rfq_requests").select("status").eq("id", id).eq("workspace_id", access.workspaceId).is("archived_at", null).maybeSingle();
  if (!current || !nextStatus[current.status]?.includes(status)) redirect(`${path}?error=status`);
  const { data: updated, error } = await supabase.from("rfq_requests").update({ status }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", current.status).select("id").maybeSingle();
  if (error || !updated) redirect(`${path}?error=status`);
  finish();
}

export async function archiveRfq(data: FormData) {
  const { supabase, access } = await rfqManager();
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: archived, error } = await supabase.from("rfq_requests").update({ archived_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", access.workspaceId).in("status", ["rejected", "cancelled"]).is("archived_at", null).select("id").maybeSingle();
  if (error || !archived) redirect(`${path}?error=archive`);
  finish();
}

export async function restoreRfq(data: FormData) {
  const { supabase, access } = await rfqManager();
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: restored, error } = await supabase.from("rfq_requests").update({ archived_at: null }).eq("id", id).eq("workspace_id", access.workspaceId).in("status", ["rejected", "cancelled"]).not("archived_at", "is", null).select("id").maybeSingle();
  if (error || !restored) redirect(`${path}?error=archive`);
  finish();
}
