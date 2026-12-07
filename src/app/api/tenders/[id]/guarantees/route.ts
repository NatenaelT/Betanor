import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const guaranteeTypes = new Set([
  "CPO",
  "BANK_GUARANTEE",
  "BID_SECURITY",
  "PERFORMANCE_GUARANTEE",
  "ADVANCE_PAYMENT_GUARANTEE",
  "OTHER_GUARANTEE",
]);
const guaranteeStatuses = new Set([
  "REQUESTED",
  "IN_PREPARATION",
  "ISSUED",
  "SUBMITTED",
  "ACTIVE",
  "EXPIRING_SOON",
  "RETURNED",
  "RELEASED",
  "EXPIRED",
  "CANCELLED",
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type GuaranteeBody = Record<string, unknown>;

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function dateValue(value: unknown) {
  const date = clean(value);
  if (!date) return { valid: true, value: null };
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return { valid: /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(date), value: date };
}

function parseFields(body: GuaranteeBody, partial: boolean) {
  const patch: Record<string, unknown> = {};
  const errors: string[] = [];
  const textFields = [
    ["financialInstitution", "financial_institution", 240],
    ["beneficiary", "beneficiary", 240],
    ["purpose", "purpose", 500],
    ["notes", "notes", 2000],
  ] as const;

  if (!partial || "referenceNumber" in body) {
    const reference = clean(body.referenceNumber);
    if (!reference || reference.length > 120) errors.push("Enter a reference number up to 120 characters.");
    else patch.reference_number = reference;
  }

  if (!partial || "guaranteeType" in body) {
    const type = clean(body.guaranteeType).toUpperCase();
    if (!guaranteeTypes.has(type)) errors.push("Choose a valid guarantee type.");
    else patch.guarantee_type = type;
  }

  if (!partial || "amount" in body) {
    const amount = clean(body.amount);
    if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(amount)) errors.push("Enter a non-negative amount with up to two decimal places.");
    else patch.amount = amount;
  }

  if (!partial || "currencyCode" in body) {
    const currency = clean(body.currencyCode || "ETB").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) errors.push("Currency must be a three-letter code.");
    else patch.currency_code = currency;
  }

  if (!partial || "status" in body) {
    const status = clean(body.status || "REQUESTED").toUpperCase();
    if (!guaranteeStatuses.has(status)) errors.push("Choose a valid guarantee status.");
    else patch.status = status;
  }

  for (const [input, column] of [["issueDate", "issue_date"], ["expiryDate", "expiry_date"], ["releaseReturnDate", "release_return_date"]] as const) {
    if (!partial || input in body) {
      const result = dateValue(body[input]);
      if (!result.valid) errors.push("Enter valid issue, expiry, and return dates.");
      else patch[column] = result.value;
    }
  }

  for (const [input, column, maxLength] of textFields) {
    if (!partial || input in body) {
      const value = clean(body[input]);
      if (value.length > maxLength) errors.push(`Keep ${input.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)} under ${maxLength} characters.`);
      else patch[column] = value || null;
    }
  }

  return { patch, error: errors[0] ?? null };
}

async function resolveRequest(id: string) {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.workspaceId || !access.userId || !access.permissions.has("tender.manage_guarantees")) {
    return { supabase, access, response: NextResponse.json({ error: "Guarantee management permission is required." }, { status: 403 }), tender: null };
  }
  const { data: tender } = await supabase
    .from("tenders")
    .select("id,status")
    .eq("id", id)
    .eq("workspace_id", access.workspaceId)
    .maybeSingle();
  if (!tender) return { supabase, access, response: NextResponse.json({ error: "Tender not found." }, { status: 404 }), tender: null };
  if (tender.status === "SUBMITTED") return { supabase, access, response: NextResponse.json({ error: "Submitted tender guarantees are locked." }, { status: 409 }), tender };
  return { supabase, access, response: null, tender };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, access, response, tender } = await resolveRequest(id);
  if (response) return response;
  const body = (await request.json().catch(() => ({}))) as GuaranteeBody;
  const { patch, error: validationError } = parseFields(body, false);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 422 });
  const { data, error } = await supabase.from("tender_guarantees").insert({ ...patch, tender_id: tender!.id, responsible_user_id: access.userId }).select("*").single();
  if (error) return NextResponse.json({ error: error.code === "23505" ? "That guarantee reference is already used for this tender." : error.message }, { status: error.code === "23505" ? 409 : 400 });
  return NextResponse.json({ guarantee: data }, { status: 201 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, response, tender } = await resolveRequest(id);
  if (response) return response;
  const body = (await request.json().catch(() => ({}))) as GuaranteeBody;
  const guaranteeId = clean(body.id);
  if (!uuidPattern.test(guaranteeId)) return NextResponse.json({ error: "Choose a valid guarantee record." }, { status: 422 });
  const { patch, error: validationError } = parseFields(body, true);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 422 });
  if (!Object.keys(patch).length) return NextResponse.json({ error: "No guarantee changes were provided." }, { status: 422 });
  const { data, error } = await supabase
    .from("tender_guarantees")
    .update(patch)
    .eq("id", guaranteeId)
    .eq("tender_id", tender!.id)
    .select("*")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.code === "23505" ? "That guarantee reference is already used for this tender." : error.message }, { status: error.code === "23505" ? 409 : 400 });
  if (!data) return NextResponse.json({ error: "Guarantee not found or not available to your role." }, { status: 404 });
  return NextResponse.json({ guarantee: data });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, response, tender } = await resolveRequest(id);
  if (response) return response;
  const body = (await request.json().catch(() => ({}))) as GuaranteeBody;
  const guaranteeId = clean(body.id);
  if (!uuidPattern.test(guaranteeId)) return NextResponse.json({ error: "Choose a valid guarantee record." }, { status: 422 });
  const { data: guarantee } = await supabase.from("tender_guarantees").select("id,status").eq("id", guaranteeId).eq("tender_id", tender!.id).maybeSingle();
  if (!guarantee) return NextResponse.json({ error: "Guarantee not found." }, { status: 404 });
  if (!["REQUESTED", "IN_PREPARATION"].includes(guarantee.status)) {
    return NextResponse.json({ error: "Only requested or in-preparation guarantees can be cancelled through this action. Update an issued security to retain its history." }, { status: 409 });
  }
  const { data, error } = await supabase
    .from("tender_guarantees")
    .update({ status: "CANCELLED" })
    .eq("id", guaranteeId)
    .eq("tender_id", tender!.id)
    .in("status", ["REQUESTED", "IN_PREPARATION"])
    .select("id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data) return NextResponse.json({ error: "Guarantee could not be cancelled." }, { status: 409 });
  return NextResponse.json({ cancelled: true });
}
