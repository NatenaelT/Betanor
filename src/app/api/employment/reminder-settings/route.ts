import { NextResponse } from "next/server";

import { employmentContext } from "@/lib/employment/server";

export const dynamic = "force-dynamic";

const defaults = {
  contract_expiry_days: [30, 14, 7, 1],
  probation_end_days: [14, 7, 1],
  deliverable_due_days: [7, 3, 1],
  review_due_days: [14, 7, 1],
};

function canManage(access: { permissions: Set<string> }) {
  return access.permissions.has("employment.reminder.manage") || access.permissions.has("hr.manage");
}

export async function GET() {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId) return NextResponse.json({ error: "Workspace access is required." }, { status: 403 });
  if (!canManage(access)) return NextResponse.json({ error: "Reminder settings access is required." }, { status: 403 });
  const { data, error } = await supabase.from("employment_reminder_settings").select("contract_expiry_days,probation_end_days,deliverable_due_days,review_due_days").eq("workspace_id", access.workspaceId).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ settings: { ...defaults, ...(data ?? {}) } });
}

export async function PATCH(request: Request) {
  const { supabase, access } = await employmentContext();
  if (!access.workspaceId || !access.userId) return NextResponse.json({ error: "Sign in with workspace access to update reminders." }, { status: 401 });
  if (!canManage(access)) return NextResponse.json({ error: "Reminder settings access is required." }, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Reminder settings are invalid." }, { status: 422 });
  const value = body as Record<string, unknown>;
  const normalize = (candidate: unknown) => {
    if (!Array.isArray(candidate) || candidate.length < 1 || candidate.length > 12) return null;
    const values = [...new Set(candidate.map(Number))];
    if (values.some((number) => !Number.isInteger(number) || number < 1 || number > 365)) return null;
    return values.sort((a, b) => b - a);
  };
  const settings = {
    contract_expiry_days: normalize(value.contract_expiry_days),
    probation_end_days: normalize(value.probation_end_days),
    deliverable_due_days: normalize(value.deliverable_due_days),
    review_due_days: normalize(value.review_due_days),
  };
  if (Object.values(settings).some((items) => items === null)) return NextResponse.json({ error: "Enter 1–12 whole-day offsets from 1 to 365 for each reminder type." }, { status: 422 });
  const { data, error } = await supabase.from("employment_reminder_settings").upsert({ workspace_id: access.workspaceId, ...settings, updated_by: access.userId, updated_at: new Date().toISOString() }).select("contract_expiry_days,probation_end_days,deliverable_due_days,review_due_days").single();
  if (error || !data) return NextResponse.json({ error: error?.message || "Reminder settings could not be saved." }, { status: 400 });
  return NextResponse.json({ settings: data });
}
