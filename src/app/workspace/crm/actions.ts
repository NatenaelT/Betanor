"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

const crmPath = "/workspace/crm";
const statuses = new Set(["draft", "submitted", "in_review", "approved", "rejected", "cancelled"]);
const priorities = new Set(["low", "medium", "high", "urgent"]);
const stages = new Set(["qualified", "proposal", "negotiation", "won", "lost"]);

function field(data: FormData, name: string) {
  return String(data.get(name) ?? "").trim();
}

async function crmManager() {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.userId || !access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has("crm.write")) {
    redirect(`${crmPath}?error=access`);
  }
  return { supabase, access };
}

function finish(kind: string) {
  revalidatePath(crmPath);
  redirect(`${crmPath}?saved=${encodeURIComponent(kind)}`);
}

function emailValue(value: string) {
  if (!value) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : undefined;
}

function moneyValue(value: string) {
  if (!value) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= 999999999999 ? amount : undefined;
}

async function customerInWorkspace(customerId: string, workspaceId: string) {
  if (!customerId) return true;
  const supabase = await createClient();
  const { data } = await supabase.from("customers").select("id").eq("id", customerId).eq("workspace_id", workspaceId).maybeSingle();
  return Boolean(data);
}

export async function saveCustomer(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const name = field(data, "name");
  const email = emailValue(field(data, "email"));
  if (!name || name.length > 180 || email === undefined) redirect(`${crmPath}?error=validation`);
  const values = {
    name,
    legal_name: field(data, "legalName").slice(0, 180) || null,
    email,
    phone: field(data, "phone").slice(0, 80) || null,
    address: field(data, "address").slice(0, 1000) || null,
    city: field(data, "city").slice(0, 100) || null,
    sub_city: field(data, "subCity").slice(0, 100) || null,
    woreda: field(data, "woreda").slice(0, 50) || null,
    tin: field(data, "tin").slice(0, 32) || null,
    vat_registration_number: field(data, "vatNumber").slice(0, 32) || null,
  };
  const result = id
    ? await supabase.from("customers").update(values).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("customers").insert({ ...values, workspace_id: access.workspaceId, status: "active" }).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${crmPath}?error=save`);
  finish("customer");
}

export async function saveContact(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const customerId = field(data, "customerId");
  const firstName = field(data, "firstName");
  const email = emailValue(field(data, "email"));
  if (!customerId || !firstName || firstName.length > 100 || email === undefined || !(await customerInWorkspace(customerId, access.workspaceId))) {
    redirect(`${crmPath}?error=validation`);
  }
  const values = {
    customer_id: customerId,
    first_name: firstName,
    last_name: field(data, "lastName").slice(0, 100) || "—",
    title: field(data, "title").slice(0, 120) || null,
    email,
    phone: field(data, "phone").slice(0, 80) || null,
    is_primary: data.get("isPrimary") === "on",
  };
  const result = id
    ? await supabase.from("customer_contacts").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase.from("customer_contacts").insert(values).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${crmPath}?error=save`);
  finish("contact");
}

export async function saveLead(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const customerId = field(data, "customerId");
  const title = field(data, "title");
  const estimatedValue = moneyValue(field(data, "estimatedValue"));
  const status = field(data, "status") || "submitted";
  const priority = field(data, "priority") || "medium";
  if (!title || title.length > 180 || estimatedValue === undefined || !statuses.has(status) || !priorities.has(priority) || !(await customerInWorkspace(customerId, access.workspaceId))) {
    redirect(`${crmPath}?error=validation`);
  }
  const values = {
    customer_id: customerId || null,
    source: field(data, "source").slice(0, 100) || "direct",
    title,
    description: field(data, "description").slice(0, 5000) || null,
    estimated_value: estimatedValue,
    currency_code: (field(data, "currencyCode") || "ETB").toUpperCase().slice(0, 3),
    status,
    priority,
  };
  const result = id
    ? await supabase.from("leads").update(values).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("leads").insert({ ...values, workspace_id: access.workspaceId }).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${crmPath}?error=save`);
  finish("lead");
}

export async function saveOpportunity(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const customerId = field(data, "customerId");
  const title = field(data, "title");
  const expectedValue = moneyValue(field(data, "expectedValue"));
  const stage = field(data, "stage") || "qualified";
  const expectedCloseOn = field(data, "expectedCloseOn") || null;
  if (!title || title.length > 180 || expectedValue === undefined || !stages.has(stage) || !(await customerInWorkspace(customerId, access.workspaceId)) || (expectedCloseOn && !/^\d{4}-\d{2}-\d{2}$/.test(expectedCloseOn))) {
    redirect(`${crmPath}?error=validation`);
  }
  const values = {
    customer_id: customerId || null,
    title,
    stage,
    expected_value: expectedValue,
    currency_code: (field(data, "currencyCode") || "ETB").toUpperCase().slice(0, 3),
    expected_close_on: expectedCloseOn,
  };
  const result = id
    ? await supabase.from("opportunities").update(values).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("opportunities").insert({ ...values, workspace_id: access.workspaceId }).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${crmPath}?error=save`);
  finish("opportunity");
}

export async function archiveCrmRecord(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const kind = field(data, "kind");
  const tables = {
    customer: "customers",
    contact: "customer_contacts",
    lead: "leads",
    opportunity: "opportunities",
  } as const;
  if (!id || !(kind in tables)) redirect(`${crmPath}?error=validation`);
  const table = tables[kind as keyof typeof tables];
  if (table === "customer_contacts") {
    const { data: contact } = await supabase.from("customer_contacts").select("id,customers!inner(workspace_id)").eq("id", id).eq("customers.workspace_id", access.workspaceId).maybeSingle();
    if (!contact) redirect(`${crmPath}?error=archive`);
  }
  let query = supabase.from(table).update({ archived_at: new Date().toISOString() }).eq("id", id);
  if (table !== "customer_contacts") query = query.eq("workspace_id", access.workspaceId);
  const { data: archived, error } = await query.select("id").maybeSingle();
  if (error || !archived) redirect(`${crmPath}?error=archive`);
  finish(kind);
}

export async function restoreCrmRecord(data: FormData) {
  const { supabase, access } = await crmManager();
  const id = field(data, "id");
  const kind = field(data, "kind");
  const tables = {
    customer: "customers",
    contact: "customer_contacts",
    lead: "leads",
    opportunity: "opportunities",
  } as const;
  if (!id || !(kind in tables)) redirect(`${crmPath}?error=validation`);
  const table = tables[kind as keyof typeof tables];
  if (table === "customer_contacts") {
    const { data: contact } = await supabase.from("customer_contacts").select("id,customers!inner(workspace_id)").eq("id", id).eq("customers.workspace_id", access.workspaceId).maybeSingle();
    if (!contact) redirect(`${crmPath}?error=restore`);
  }
  let query = supabase.from(table).update({ archived_at: null }).eq("id", id);
  if (table !== "customer_contacts") query = query.eq("workspace_id", access.workspaceId);
  const { data: restored, error } = await query.select("id").maybeSingle();
  if (error || !restored) redirect(`${crmPath}?error=restore`);
  finish(kind);
}
