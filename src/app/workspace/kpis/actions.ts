"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function value(data: FormData, name: string, max = 4000) {
  return String(data.get(name) ?? "").trim().slice(0, max);
}

function optionalId(data: FormData, name: string) {
  const result = value(data, name, 50);
  return result || null;
}

function validId(id: string | null): id is string | null {
  return id === null || uuidPattern.test(id);
}

function optionalNumber(data: FormData, name: string) {
  const raw = value(data, name, 40);
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) && Math.abs(number) <= 1_000_000_000_000 ? number : undefined;
}

function dateRange(data: FormData) {
  const startsOn = value(data, "startsOn", 10) || null;
  const endsOn = value(data, "endsOn", 10) || null;
  if ((startsOn && !/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) || (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn))) return null;
  if (startsOn && endsOn && startsOn > endsOn) return null;
  return { starts_on: startsOn, ends_on: endsOn };
}

async function authorizeConfiguration() {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  if (!access.isActive || !access.hasStaffRole || !access.workspaceId || !access.permissions.has("kpi.configure")) {
    redirect("/workspace/kpis?error=permission");
  }
  return { supabase, access };
}

function finish(message: string): never {
  revalidatePath("/workspace/kpis");
  redirect(`/workspace/kpis?saved=${encodeURIComponent(message)}`);
}

function fail(message: string): never {
  redirect(`/workspace/kpis?error=${encodeURIComponent(message)}`);
}

export async function saveStrategy(data: FormData) {
  const { supabase, access } = await authorizeConfiguration();
  const id = value(data, "id", 50) || null;
  const title = value(data, "title", 180);
  const description = value(data, "description", 4000) || null;
  const dates = dateRange(data);
  if ((id && !uuidPattern.test(id)) || !title || !dates) fail("strategy");
  const result = id
    ? await supabase.from("strategies").update({ title, description, ...dates }).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("strategies").insert({ workspace_id: access.workspaceId, title, description, ...dates, status: "draft" }).select("id").maybeSingle();
  if (result.error || !result.data) fail("strategy");
  finish(id ? "strategy-updated" : "strategy-created");
}

export async function saveAnnualGoal(data: FormData) {
  const { supabase } = await authorizeConfiguration();
  const id = value(data, "id", 50) || null;
  const strategyId = optionalId(data, "strategyId");
  const ownerId = optionalId(data, "ownerId");
  const title = value(data, "title", 180);
  const description = value(data, "description", 4000) || null;
  const fiscalYear = Number(value(data, "fiscalYear", 8));
  if ((id && !uuidPattern.test(id)) || !validId(strategyId) || !strategyId || !validId(ownerId) || !title || !Number.isInteger(fiscalYear) || fiscalYear < 1 || fiscalYear > 9999) fail("annual-goal");
  const fields = { strategy_id: strategyId, owner_id: ownerId, title, description, fiscal_year: fiscalYear };
  const result = id
    ? await supabase.from("annual_goals").update(fields).eq("id", id).select("id").maybeSingle()
    : await supabase.from("annual_goals").insert({ ...fields, status: "draft" }).select("id").maybeSingle();
  if (result.error || !result.data) fail("annual-goal");
  finish(id ? "annual-goal-updated" : "annual-goal-created");
}

export async function saveDepartmentGoal(data: FormData) {
  const { supabase } = await authorizeConfiguration();
  const id = value(data, "id", 50) || null;
  const annualGoalId = optionalId(data, "annualGoalId");
  const departmentId = optionalId(data, "departmentId");
  const ownerId = optionalId(data, "ownerId");
  const title = value(data, "title", 180);
  const description = value(data, "description", 4000) || null;
  if ((id && !uuidPattern.test(id)) || !validId(annualGoalId) || !annualGoalId || !validId(departmentId) || !departmentId || !validId(ownerId) || !title) fail("department-goal");
  const fields = { annual_goal_id: annualGoalId, department_id: departmentId, owner_id: ownerId, title, description };
  const result = id
    ? await supabase.from("department_goals").update(fields).eq("id", id).select("id").maybeSingle()
    : await supabase.from("department_goals").insert({ ...fields, status: "draft" }).select("id").maybeSingle();
  if (result.error || !result.data) fail("department-goal");
  finish(id ? "department-goal-updated" : "department-goal-created");
}

export async function saveInitiative(data: FormData) {
  const { supabase, access } = await authorizeConfiguration();
  const id = value(data, "id", 50) || null;
  const departmentGoalId = optionalId(data, "departmentGoalId");
  const ownerId = optionalId(data, "ownerId");
  const title = value(data, "title", 180);
  const description = value(data, "description", 4000) || null;
  const dates = dateRange(data);
  if ((id && !uuidPattern.test(id)) || !validId(departmentGoalId) || !validId(ownerId) || !title || !dates) fail("initiative");
  const fields = { department_goal_id: departmentGoalId, owner_id: ownerId, title, description, ...dates };
  const result = id
    ? await supabase.from("initiatives").update(fields).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("initiatives").insert({ ...fields, workspace_id: access.workspaceId, status: "draft" }).select("id").maybeSingle();
  if (result.error || !result.data) fail("initiative");
  finish(id ? "initiative-updated" : "initiative-created");
}

export async function saveKpi(data: FormData) {
  const { supabase, access } = await authorizeConfiguration();
  const id = value(data, "id", 50) || null;
  const departmentId = optionalId(data, "departmentId");
  const annualGoalId = optionalId(data, "annualGoalId");
  const departmentGoalId = optionalId(data, "departmentGoalId");
  const ownerId = optionalId(data, "ownerId");
  const name = value(data, "name", 180);
  const description = value(data, "description", 4000) || null;
  const unit = value(data, "unit", 80);
  const targetValue = optionalNumber(data, "targetValue");
  const currentValue = optionalNumber(data, "currentValue");
  const periodStart = value(data, "periodStart", 10) || null;
  const periodEnd = value(data, "periodEnd", 10) || null;
  if ((id && !uuidPattern.test(id)) || !validId(departmentId) || !validId(annualGoalId) || !validId(departmentGoalId) || !validId(ownerId) || !name || !unit || targetValue === undefined || currentValue === undefined || currentValue === null || (periodStart && !/^\d{4}-\d{2}-\d{2}$/.test(periodStart)) || (periodEnd && !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) || (periodStart && periodEnd && periodStart > periodEnd)) fail("kpi");
  const fields = {
    department_id: departmentId,
    annual_goal_id: annualGoalId,
    department_goal_id: departmentGoalId,
    owner_id: ownerId,
    name,
    description,
    unit,
    target_value: targetValue,
    current_value: currentValue,
    period_start: periodStart,
    period_end: periodEnd,
  };
  const result = id
    ? await supabase.from("kpis").update(fields).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : await supabase.from("kpis").insert({ ...fields, workspace_id: access.workspaceId, status: "draft" }).select("id").maybeSingle();
  if (result.error || !result.data) fail("kpi");
  finish(id ? "kpi-updated" : "kpi-created");
}

export async function changeStrategyStatus(data: FormData) {
  const id = value(data, "id", 50);
  const status = value(data, "status", 12);
  if (!uuidPattern.test(id) || !["draft", "active", "inactive", "archived"].includes(status)) fail("status");
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  const canConfigure = access.isActive && access.hasStaffRole && access.permissions.has("kpi.configure");
  const canReview = access.isActive && access.hasStaffRole && access.permissions.has("kpi.review");
  if (!access.workspaceId || ((status === "active" || status === "inactive") && !canReview) || (status === "archived" && !canConfigure && !canReview) || (status === "draft" && !canConfigure && !canReview)) fail("permission");

  const entity = value(data, "entity", 24);
  const result = entity === "strategy"
    ? await supabase.from("strategies").update({ status }).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
    : entity === "annual_goal"
      ? await supabase.from("annual_goals").update({ status }).eq("id", id).select("id").maybeSingle()
      : entity === "department_goal"
        ? await supabase.from("department_goals").update({ status }).eq("id", id).select("id").maybeSingle()
        : entity === "initiative"
          ? await supabase.from("initiatives").update({ status }).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
          : entity === "kpi"
            ? await supabase.from("kpis").update({ status }).eq("id", id).eq("workspace_id", access.workspaceId).select("id").maybeSingle()
            : null;
  if (!result || result.error || !result.data) fail("status");
  finish(`status-${status}`);
}
