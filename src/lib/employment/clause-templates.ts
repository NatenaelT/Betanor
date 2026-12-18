export const EMPLOYMENT_CLAUSE_FIELDS = [
  { key: "scope_of_work", label: "Scope of work" },
  { key: "responsibilities", label: "Duties and responsibilities" },
  { key: "benefits", label: "Benefits and allowances", hint: "Enter one item per line." },
  { key: "payment_terms", label: "Payment terms" },
  { key: "confidentiality_terms", label: "Confidentiality terms" },
  { key: "intellectual_property_terms", label: "Intellectual property terms" },
  { key: "termination_conditions", label: "Termination conditions" },
  { key: "renewal_terms", label: "Renewal conditions" },
  { key: "special_terms", label: "Additional terms" },
] as const;

export type EmploymentClauseFieldKey = (typeof EMPLOYMENT_CLAUSE_FIELDS)[number]["key"];

export type EmploymentClauseTemplate = {
  id: string;
  field_key: EmploymentClauseFieldKey;
  name: string;
  content: string;
  is_active: boolean;
  updated_at?: string;
};

export function isEmploymentClauseFieldKey(value: unknown): value is EmploymentClauseFieldKey {
  return typeof value === "string" && EMPLOYMENT_CLAUSE_FIELDS.some((field) => field.key === value);
}
