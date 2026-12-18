export type TaxBand = { from: number; to: number | null; rate: number };

export type PayrollTaxRule = {
  rule_code: string;
  effective_from: string;
  effective_to: string | null;
  values: Record<string, unknown>;
};

export function effectiveRule(rules: PayrollTaxRule[], code: string, date: string) {
  return rules
    .filter((rule) => rule.rule_code === code && rule.effective_from <= date && (!rule.effective_to || rule.effective_to >= date))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]?.values ?? {};
}

export function progressiveIncomeTax(taxableAmount: number, bandsValue: unknown) {
  if (!Array.isArray(bandsValue)) return 0;
  const income = Math.max(0, taxableAmount);
  const bands = bandsValue as TaxBand[];
  const tax = bands.reduce((sum, band) => {
    const floor = Number(band.from);
    const ceiling = band.to == null ? income : Number(band.to);
    const rate = Number(band.rate);
    if (!Number.isFinite(floor) || !Number.isFinite(ceiling) || !Number.isFinite(rate)) return sum;
    return sum + Math.max(0, Math.min(income, ceiling) - floor) * rate;
  }, 0);
  return Math.round((tax + Number.EPSILON) * 100) / 100;
}

export function payrollDaysInCycle(start: string, end: string, contractStart: string, contractEnd: string | null) {
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  const activeStart = new Date(Math.max(startDate.getTime(), new Date(`${contractStart}T00:00:00Z`).getTime()));
  const activeEnd = new Date(Math.min(endDate.getTime(), contractEnd ? new Date(`${contractEnd}T00:00:00Z`).getTime() : endDate.getTime()));
  if (activeEnd < activeStart) return 0;
  return Math.floor((activeEnd.getTime() - activeStart.getTime()) / 86_400_000) + 1;
}

export function proratedMonthlySalary(amount: number, start: string, end: string, contractStart: string, contractEnd: string | null) {
  const activeDays = payrollDaysInCycle(start, end, contractStart, contractEnd);
  if (!activeDays) return 0;
  const cycleStart = new Date(`${start}T00:00:00Z`);
  const cycleEnd = new Date(`${end}T00:00:00Z`);
  const days = Math.floor((cycleEnd.getTime() - cycleStart.getTime()) / 86_400_000) + 1;
  if (days > 62) return amount;
  let total = 0;
  const cursor = new Date(Math.max(cycleStart.getTime(), new Date(`${contractStart}T00:00:00Z`).getTime()));
  const last = new Date(Math.min(cycleEnd.getTime(), contractEnd ? new Date(`${contractEnd}T00:00:00Z`).getTime() : cycleEnd.getTime()));
  while (cursor <= last) {
    const monthDays = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
    total += amount / monthDays;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export function compensationForCycle(item: { amount: number | string; frequency: string; effective_from: string; effective_to: string | null }, start: string, end: string) {
  const amount = Number(item.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (item.effective_from > end || (item.effective_to && item.effective_to < start)) return 0;
  if (item.frequency === "annual") return amount / 12;
  if (item.frequency === "one_time") return item.effective_from >= start && item.effective_from <= end ? amount : 0;
  if (item.frequency === "per_unit") return 0;
  return amount;
}
