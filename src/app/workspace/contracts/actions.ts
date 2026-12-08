"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

const path = "/workspace/contracts";
function value(data: FormData, key: string) { return String(data.get(key) ?? "").trim(); }

async function contractAccess(permission: "contract.create" | "contract.edit" | "contract.approve") {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.userId || !access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has(permission)) redirect(`${path}?error=access`);
  return { supabase, access };
}

async function validateRelations(supabase: Awaited<ReturnType<typeof createClient>>, workspaceId: string, customerId: string, quotationId: string) {
  if (customerId) {
    const { data } = await supabase.from("customers").select("id").eq("id", customerId).eq("workspace_id", workspaceId).is("archived_at", null).maybeSingle();
    if (!data) return false;
  }
  if (quotationId) {
    const { data } = await supabase.from("quotations").select("id").eq("id", quotationId).eq("workspace_id", workspaceId).eq("status", "approved").is("archived_at", null).maybeSingle();
    if (!data) return false;
  }
  return true;
}

function contractValues(data: FormData) {
  const title = value(data, "title");
  const startsOn = value(data, "startsOn") || null;
  const endsOn = value(data, "endsOn") || null;
  const rawAmount = value(data, "valueAmount");
  const amount = rawAmount ? Number(rawAmount) : null;
  const rawExpiry = value(data, "expiryNoticeDays") || "30";
  const expiry = Number(rawExpiry);
  const currency = (value(data, "currencyCode") || "ETB").toUpperCase();
  if (!title || title.length > 180 || (startsOn && endsOn && endsOn < startsOn) || (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 999999999999.99)) || !Number.isInteger(expiry) || expiry < 1 || expiry > 365 || !/^[A-Z]{3}$/.test(currency)) return null;
  return {
    title,
    customer_id: value(data, "customerId") || null,
    quotation_id: value(data, "quotationId") || null,
    starts_on: startsOn,
    ends_on: endsOn,
    value_amount: amount,
    currency_code: currency,
    contract_language: value(data, "contractLanguage").slice(0, 40) || "English",
    governing_law: value(data, "governingLaw").slice(0, 180) || "Federal Democratic Republic of Ethiopia",
    place_of_execution: value(data, "placeOfExecution").slice(0, 200) || "Addis Ababa, Ethiopia",
    supplier_tin: value(data, "supplierTin").slice(0, 32) || null,
    customer_tin: value(data, "customerTin").slice(0, 32) || null,
    expiry_notice_days: expiry,
  };
}

function finish() { revalidatePath(path); redirect(`${path}?saved=1`); }

export async function saveContract(data: FormData) {
  const id = value(data, "id");
  const { supabase, access } = await contractAccess(id ? "contract.edit" : "contract.create");
  const values = contractValues(data);
  if (!values || !(await validateRelations(supabase, access.workspaceId, values.customer_id ?? "", values.quotation_id ?? ""))) redirect(`${path}?error=validation`);
  if (id) {
    const { data: updated, error } = await supabase.from("contracts").update(values).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").is("archived_at", null).select("id").maybeSingle();
    if (error || !updated) redirect(`${path}?error=save`);
  } else {
    const year = new Intl.DateTimeFormat("en", { timeZone: "Africa/Addis_Ababa", year: "numeric" }).format(new Date());
    const contractNumber = `BTNR-CTR-${year}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
    const { data: created, error } = await supabase.from("contracts").insert({ ...values, workspace_id: access.workspaceId, contract_number: contractNumber, status: "draft" }).select("id").maybeSingle();
    if (error || !created) redirect(`${path}?error=save`);
  }
  finish();
}

export async function archiveContract(data: FormData) {
  const { supabase, access } = await contractAccess("contract.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: archived, error } = await supabase.from("contracts").update({ archived_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").is("archived_at", null).select("id").maybeSingle();
  if (error || !archived) redirect(`${path}?error=archive`);
  finish();
}

export async function restoreContract(data: FormData) {
  const { supabase, access } = await contractAccess("contract.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: restored, error } = await supabase.from("contracts").update({ archived_at: null }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").not("archived_at", "is", null).select("id").maybeSingle();
  if (error || !restored) redirect(`${path}?error=archive`);
  finish();
}

export async function submitContract(data: FormData) {
  const { supabase, access } = await contractAccess("contract.edit");
  const id = value(data, "id");
  if (!id) redirect(`${path}?error=validation`);
  const { data: updated, error } = await supabase.from("contracts").update({ status: "submitted" }).eq("id", id).eq("workspace_id", access.workspaceId).eq("status", "draft").is("archived_at", null).select("id").maybeSingle();
  if (error || !updated) redirect(`${path}?error=status`);
  finish();
}

export async function decideContract(data: FormData) {
  const decision = value(data, "decision");
  const { supabase, access } = await contractAccess("contract.approve");
  const id = value(data, "id");
  if (!id || !["approved", "rejected"].includes(decision)) redirect(`${path}?error=validation`);
  const { data: updated, error } = await supabase.from("contracts").update({ status: decision }).eq("id", id).eq("workspace_id", access.workspaceId).in("status", ["submitted", "in_review"]).is("archived_at", null).select("id").maybeSingle();
  if (error || !updated) redirect(`${path}?error=status`);
  finish();
}
