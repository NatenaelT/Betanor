"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

const path = "/workspace/quotations";

function value(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }

async function quoteAccess(permission: "quotation.create" | "quotation.edit" | "quotation.approve") {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.userId || !access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has(permission)) redirect(`${path}?error=access`);
  return { supabase, access };
}

function finish() { revalidatePath(path); redirect(`${path}?saved=1`); }

export async function saveQuotation(data: FormData) {
  const id = value(data, "id") || null;
  const { supabase, access } = await quoteAccess(id ? "quotation.edit" : "quotation.create");
  const title = value(data, "title");
  const customerId = value(data, "customerId") || null;
  const vatRate = Number(value(data, "vatRate") || "0");
  const currency = (value(data, "currencyCode") || "ETB").toUpperCase();
  const descriptions = data.getAll("lineDescription").map((item) => String(item).trim());
  const quantities = data.getAll("lineQuantity").map((item) => String(item).trim());
  const prices = data.getAll("linePrice").map((item) => String(item).trim());
  const types = data.getAll("lineType").map((item) => String(item).trim());
  if (!title || title.length > 180 || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100 || !/^[A-Z]{3}$/.test(currency)) redirect(`${path}?error=validation`);
  const items = descriptions.map((description, index) => ({ description, quantity: quantities[index] || "1", unit_price: prices[index] || "0", item_type: types[index] || "service" })).filter((item) => item.description);
  if (!items.length || items.length > 50 || descriptions.some((description, index) => !description && (quantities[index] || prices[index]))) redirect(`${path}?error=validation`);
  const values = {
    workspace_id_input: access.workspaceId,
    quotation_id_input: id,
    customer_id_input: customerId,
    title_input: title,
    currency_code_input: currency,
    vat_rate_input: vatRate,
    tax_inclusive_input: data.get("taxInclusive") === "on",
    payment_terms_input: value(data, "paymentTerms") || null,
    delivery_terms_input: value(data, "deliveryTerms") || null,
    place_of_supply_input: value(data, "placeOfSupply") || "Addis Ababa, Ethiopia",
    items_input: items,
  };
  const { data: quotationId, error } = await supabase.rpc("save_quotation_draft", values);
  if (error || !quotationId) redirect(`${path}?error=save`);
  finish();
}

export async function archiveQuotation(data: FormData) {
  const { supabase, access } = await quoteAccess("quotation.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: archived, error } = await supabase.from("quotations").update({ archived_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").is("archived_at", null).select("id").maybeSingle();
  if (error || !archived) redirect(`${path}?error=archive`);
  finish();
}

export async function restoreQuotation(data: FormData) {
  const { supabase, access } = await quoteAccess("quotation.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: restored, error } = await supabase.from("quotations").update({ archived_at: null }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").not("archived_at", "is", null).select("id").maybeSingle();
  if (error || !restored) redirect(`${path}?error=archive`);
  finish();
}

export async function submitQuotation(data: FormData) {
  const { supabase, access } = await quoteAccess("quotation.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: updated, error } = await supabase.from("quotations").update({ status: "submitted" }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").is("archived_at", null).select("id").maybeSingle();
  if (error || !updated) redirect(`${path}?error=status`);
  finish();
}

export async function decideQuotation(data: FormData) {
  const decision = value(data, "decision");
  const { supabase, access } = await quoteAccess("quotation.approve");
  const id = value(data, "id");
  if (!id || !["approved", "rejected"].includes(decision)) redirect(`${path}?error=validation`);
  const { data: updated, error } = await supabase.from("quotations").update({ status: decision }).eq("id", id).eq("workspace_id", access.workspaceId).in("status", ["submitted", "in_review"]).is("archived_at", null).select("id").maybeSingle();
  if (error || !updated) redirect(`${path}?error=status`);
  finish();
}
