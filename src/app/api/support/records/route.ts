import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export const dynamic = "force-dynamic";

const sections = {
  contracts: { table: "support_contracts", permission: "support.manage_contracts", archive: { status: "closed" } },
  assets: { table: "support_assets", permission: "support.manage_assets", archive: { status: "retired" } },
  schedule: { table: "support_schedule_entries", permission: "support.manage_schedule", archive: null },
  lifecycle: { table: "support_lifecycle_records", permission: "support.manage_assets", archive: { status: "cancelled" } },
  sla: { table: "support_sla_policies", permission: "support.manage_contracts", archive: { is_active: false } },
} as const;

type Section = keyof typeof sections;
type AnyRecord = Record<string, unknown>;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const textValue = (value: unknown, limit: number, required = false) => {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) throw new Error("Complete all required fields.");
  if (result.length > limit) throw new Error("One of the fields is too long.");
  return result || null;
};
const idValue = (value: unknown) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new Error("Choose a valid related record.");
  return value;
};
const dateValue = (value: unknown) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new Error("Enter a valid date.");
  return value;
};
const boolValue = (value: unknown, fallback = false) => typeof value === "boolean" ? value : fallback;
const intValue = (value: unknown, fallback: number, max = 100000) => {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) throw new Error("Enter a valid positive whole number.");
  return parsed;
};

function parseRecord(section: Section, input: unknown): AnyRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("The record details are invalid.");
  const source = input as AnyRecord;
  if (section === "contracts") {
    const status = textValue(source.status, 20, true);
    if (!["draft", "active", "suspended", "expired", "closed"].includes(status ?? "")) throw new Error("Choose a valid contract status.");
    const scopes = Array.isArray(source.service_scope) ? source.service_scope : typeof source.service_scope === "string" ? source.service_scope.split(/\r?\n/) : [];
    return {
      code: textValue(source.code, 60, true), title: textValue(source.title, 180, true),
      customer_id: idValue(source.customer_id), project_id: idValue(source.project_id), sla_id: idValue(source.sla_id),
      service_scope: scopes.map((item) => typeof item === "string" ? item.trim().slice(0, 120) : "").filter(Boolean).slice(0, 40),
      remote_support: boolValue(source.remote_support, true), onsite_support: boolValue(source.onsite_support, true),
      status, starts_on: dateValue(source.starts_on), ends_on: dateValue(source.ends_on),
    };
  }
  if (section === "assets") {
    const status = textValue(source.status, 20, true);
    if (!["active", "repair", "retired", "lost"].includes(status ?? "")) throw new Error("Choose a valid asset status.");
    return {
      asset_tag: textValue(source.asset_tag, 80, true), asset_type: textValue(source.asset_type, 100, true),
      customer_id: idValue(source.customer_id), project_id: idValue(source.project_id), brand: textValue(source.brand, 100),
      model: textValue(source.model, 100), serial_number: textValue(source.serial_number, 120), location: textValue(source.location, 180),
      operating_system: textValue(source.operating_system, 100), status, installed_on: dateValue(source.installed_on), notes: textValue(source.notes, 4000),
    };
  }
  if (section === "schedule") {
    const title = textValue(source.title, 180, true);
    const weekday = source.weekday == null || source.weekday === "" ? null : Number(source.weekday);
    if (weekday !== null && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)) throw new Error("Choose a valid weekday.");
    const startsAt = textValue(source.starts_at, 8);
    const endsAt = textValue(source.ends_at, 8);
    if ((startsAt && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(startsAt)) || (endsAt && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(endsAt))) throw new Error("Enter times in 24-hour format.");
    if (startsAt && endsAt && endsAt <= startsAt) throw new Error("The end time must be after the start time.");
    const scheduledFor = textValue(source.scheduled_for, 40);
    if (scheduledFor && Number.isNaN(Date.parse(scheduledFor))) throw new Error("Enter a valid scheduled date and time.");
    return {
      title, customer_id: idValue(source.customer_id), project_id: idValue(source.project_id),
      assigned_employee_id: idValue(source.assigned_employee_id), weekday, starts_at: startsAt, ends_at: endsAt,
      scheduled_for: scheduledFor ? new Date(scheduledFor).toISOString() : null,
      location: textValue(source.location, 180), entry_type: textValue(source.entry_type, 50, true),
    };
  }
  if (section === "lifecycle") {
    const type = textValue(source.lifecycle_type, 20, true);
    const status = textValue(source.status, 20, true);
    if (!["onboarding", "offboarding"].includes(type ?? "")) throw new Error("Choose onboarding or offboarding.");
    if (!["pending", "in_progress", "completed", "cancelled"].includes(status ?? "")) throw new Error("Choose a valid lifecycle status.");
    const checklist = Array.isArray(source.checklist) ? source.checklist : typeof source.checklist === "string" ? source.checklist.split(/\r?\n/) : [];
    return {
      employee_name: textValue(source.employee_name, 180, true), employee_email: textValue(source.employee_email, 254),
      customer_id: idValue(source.customer_id), project_id: idValue(source.project_id), lifecycle_type: type, status,
      due_on: dateValue(source.due_on), checklist: checklist.map((item) => typeof item === "string" ? item.trim().slice(0, 180) : "").filter(Boolean).slice(0, 100),
    };
  }
  const name = textValue(source.name, 100, true);
  let supportHours: unknown = {};
  if (typeof source.support_hours === "string" && source.support_hours.trim()) {
    try { supportHours = JSON.parse(source.support_hours); } catch { throw new Error("Support hours must be valid JSON."); }
  } else if (source.support_hours && typeof source.support_hours === "object" && !Array.isArray(source.support_hours)) supportHours = source.support_hours;
  if (!supportHours || typeof supportHours !== "object" || Array.isArray(supportHours) || JSON.stringify(supportHours).length > 8000) throw new Error("Support hours must be a small JSON object.");
  const active = typeof source.is_active === "boolean" ? source.is_active : source.is_active !== "false";
  return {
    name, first_response_minutes: intValue(source.first_response_minutes, 240, 525600),
    resolution_minutes: intValue(source.resolution_minutes, 2880, 525600), support_hours: supportHours, is_active: active,
  };
}

async function authorize(requestBody: AnyRecord) {
  const section = requestBody.section;
  if (typeof section !== "string" || !Object.hasOwn(sections, section)) return { error: NextResponse.json({ error: "Choose a supported record type." }, { status: 422 }) };
  const key = section as Section;
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.workspaceId || !access.userId || !access.isActive || !access.hasStaffRole) return { error: NextResponse.json({ error: "Active staff sign-in is required." }, { status: 401 }) };
  if (!access.permissions.has(sections[key].permission)) return { error: NextResponse.json({ error: "You do not have permission to manage this record." }, { status: 403 }) };
  return { section: key, supabase, access };
}

async function verifyRelations(db: Awaited<ReturnType<typeof createClient>>, section: Section, record: AnyRecord, workspaceId: string, currentRecord?: AnyRecord) {
  const relations: Array<["customers" | "projects" | "support_sla_policies" | "employees", unknown]> = [["customers", record.customer_id]];
  if (section !== "sla") relations.push(["projects", record.project_id]);
  if (section === "contracts") relations.push(["support_sla_policies", record.sla_id]);
  if (section === "schedule") relations.push(["employees", record.assigned_employee_id]);
  const relationFields: Record<string, string> = { customers: "customer_id", projects: "project_id", support_sla_policies: "sla_id", employees: "assigned_employee_id" };
  for (const [table, id] of relations) {
    if (!id) continue;
    const relationField = relationFields[table];
    if (currentRecord && relationField && id === currentRecord[relationField]) continue;
    const { data, error } = await db.from(table).select("id").eq("id", id).eq("workspace_id", workspaceId).maybeSingle();
    if (error || !data) throw new Error("A linked customer, project, SLA, or employee is unavailable in this workspace.");
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as AnyRecord;
  const auth = await authorize(body);
  if (auth.error) return auth.error;
  try {
    const record = parseRecord(auth.section, body.record);
    if (auth.section === "contracts" && !record.customer_id) throw new Error("Choose a customer for this contract.");
    if (["assets", "schedule", "lifecycle"].includes(auth.section) && !record.customer_id) throw new Error("Choose a customer for this record.");
    await verifyRelations(auth.supabase, auth.section, record, auth.access.workspaceId!);
    if (auth.section === "lifecycle") record.created_by = auth.access.userId;
    const { data, error } = await auth.supabase.from(sections[auth.section].table)
      .insert({ ...record, workspace_id: auth.access.workspaceId }).select("id").single();
    if (error) return NextResponse.json({ error: error.code === "23505" ? "That code or tag is already in use." : "The record could not be saved. Check related records and permissions." }, { status: error.code === "23505" ? 409 : 400 });
    return NextResponse.json({ id: data.id }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Check the record fields." }, { status: 422 });
  }
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => ({})) as AnyRecord;
  const auth = await authorize(body);
  if (auth.error) return auth.error;
  if (typeof body.id !== "string" || !uuidPattern.test(body.id)) return NextResponse.json({ error: "A valid record is required." }, { status: 422 });
  try {
    const table = sections[auth.section].table;
    if (body.action === "archive") {
      const archive = sections[auth.section].archive;
      if (!archive) return NextResponse.json({ error: "Scheduled visits can be removed only before they begin." }, { status: 409 });
      const { data, error } = await auth.supabase.from(table).update(archive).eq("id", body.id).eq("workspace_id", auth.access.workspaceId).select("id").maybeSingle();
      if (error || !data) return NextResponse.json({ error: "The record could not be archived." }, { status: 400 });
      return NextResponse.json({ archived: true });
    }
    let currentRecord: AnyRecord | undefined;
    if (auth.section !== "sla") {
      const relationColumns = auth.section === "contracts" ? "customer_id,project_id,sla_id" : auth.section === "schedule" ? "customer_id,project_id,assigned_employee_id" : "customer_id,project_id";
      const { data: current, error } = await auth.supabase.from(sections[auth.section].table).select(relationColumns).eq("id", body.id).eq("workspace_id", auth.access.workspaceId).maybeSingle();
      if (error || !current) return NextResponse.json({ error: "Record not found." }, { status: 404 });
      currentRecord = current as unknown as AnyRecord;
    }
    const record = parseRecord(auth.section, body.record);
    if (["contracts", "assets", "schedule", "lifecycle"].includes(auth.section) && !record.customer_id) throw new Error("Choose a customer for this record.");
    await verifyRelations(auth.supabase, auth.section, record, auth.access.workspaceId!, currentRecord);
    const { data, error } = await auth.supabase.from(table).update(record).eq("id", body.id).eq("workspace_id", auth.access.workspaceId).select("id").maybeSingle();
    if (error || !data) return NextResponse.json({ error: error?.code === "23505" ? "That code or tag is already in use." : "The record could not be updated." }, { status: error?.code === "23505" ? 409 : 400 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Check the record fields." }, { status: 422 });
  }
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({})) as AnyRecord;
  const auth = await authorize(body);
  if (auth.error) return auth.error;
  if (auth.section !== "schedule" || typeof body.id !== "string" || !uuidPattern.test(body.id)) return NextResponse.json({ error: "This record must be archived to preserve its history." }, { status: 409 });
  const { data: entry } = await auth.supabase.from("support_schedule_entries").select("id,scheduled_for,weekday").eq("id", body.id).eq("workspace_id", auth.access.workspaceId).maybeSingle();
  const isFutureVisit = Boolean(entry?.scheduled_for && new Date(entry.scheduled_for).getTime() > Date.now());
  const isRecurringRule = entry?.scheduled_for == null && entry?.weekday != null;
  if (!entry || (!isFutureVisit && !isRecurringRule)) return NextResponse.json({ error: "Only a future visit or recurring schedule rule can be deleted." }, { status: 409 });
  const { error } = await auth.supabase.from("support_schedule_entries").delete().eq("id", body.id).eq("workspace_id", auth.access.workspaceId);
  if (error) return NextResponse.json({ error: "The scheduled visit could not be deleted." }, { status: 400 });
  return NextResponse.json({ deleted: true });
}
