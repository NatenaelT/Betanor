const codes = new Set(["monthly_employment_income_tax", "private_employee_pension"]);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(new Date());

export function parseEmploymentStatutoryRule(body: Record<string, unknown>) {
  const ruleCode = typeof body.rule_code === "string" && codes.has(body.rule_code) ? body.rule_code : "";
  const from = typeof body.effective_from === "string" ? body.effective_from : "";
  const to = typeof body.effective_to === "string" && body.effective_to ? body.effective_to : null;
  const source = typeof body.source_reference === "string" ? body.source_reference.trim().slice(0, 1000) : "";
  const values = body.values && typeof body.values === "object" && !Array.isArray(body.values) ? body.values as Record<string, unknown> : {};
  if (!ruleCode || !/^\d{4}-\d{2}-\d{2}$/.test(from) || from <= today()) throw new Error("Choose a rule and a future effective date.");
  if (to && (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from)) throw new Error("The end date must be on or after the effective date.");
  if (ruleCode === "monthly_employment_income_tax") {
    const bands = values.bands;
    if (!Array.isArray(bands) || !bands.length || bands.some((band) => !band || typeof band !== "object" || !Number.isFinite(Number((band as Record<string, unknown>).from)) || !Number.isFinite(Number((band as Record<string, unknown>).rate)) || Number((band as Record<string, unknown>).from) < 0 || Number((band as Record<string, unknown>).rate) < 0 || Number((band as Record<string, unknown>).rate) > 1)) throw new Error("Tax values must include tax bands with valid income thresholds and rates from 0 to 1.");
  } else if (!["employee_rate", "employer_rate", "applicable_after_days"].every((key) => Number.isFinite(Number(values[key]))) || Number(values.employee_rate) < 0 || Number(values.employee_rate) > 1 || Number(values.employer_rate) < 0 || Number(values.employer_rate) > 1 || Number(values.applicable_after_days) < 0) {
    throw new Error("Pension values need valid employee and employer rates from 0 to 1 and non-negative eligibility days.");
  }
  return { rule_code: ruleCode, effective_from: from, effective_to: to, values, source_reference: source || null };
}
