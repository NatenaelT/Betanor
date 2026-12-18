import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { resolveWorkspace } from "@/lib/workspace-context";

export async function employmentContext() {
  const supabase = await createClient();
  const access = await resolveWorkspace(supabase);
  return { supabase, access };
}

export function canManageEmployment(access: Awaited<ReturnType<typeof resolveWorkspace>>) {
  return access.permissions.has("employment.contract.manage") || access.permissions.has("hr.manage");
}

export function canReadEmployment(access: Awaited<ReturnType<typeof resolveWorkspace>>) {
  return access.permissions.has("employment.contract.read_self") || access.permissions.has("employment.contract.read_all") || canManageEmployment(access) || access.permissions.has("hr.read");
}

export function canReadAllEmployment(access: Awaited<ReturnType<typeof resolveWorkspace>>) {
  return access.permissions.has("employment.contract.read_all") || canManageEmployment(access) || access.permissions.has("hr.read");
}

export function parseJsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function getEmploymentAgreement(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase.rpc("get_employment_contract", { p_contract_id: id });
  if (error) return { data: null, error };
  const value = data as { agreement?: Record<string, unknown>; employee?: Record<string, unknown> } | null;
  return { data: value, error: null };
}
