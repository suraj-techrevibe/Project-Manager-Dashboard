/** Types and sums for cost rates, project budgets and the weekly hours counted against them. */

export type CostSettings = { working_days: number; hours_per_day: number };
export type CostRate = { name: string; employee_id: string | null; monthly_cost: number; hourly_rate?: number };
export type BudgetLine = { person: string; employee_id: string | null; description: string; hours: number; hourly_rate?: number | null };
export type BudgetInput = {
  scope: string | null; start_date: string | null; target_date: string | null; contingency_percent: number; lines: BudgetLine[];
};
export type ProjectBudget = BudgetInput & {
  id: number; project_id: string; project_name: string; revision: number; status: 'draft' | 'approved';
  approved_hours: number | null; approved_amount: number | null;
  approved_by: string | null; approved_on: string | null; approval_note: string | null;
};
export type UsageEntry = {
  plan_id: number; week_start: string; week_end: string; uid: string; carried_from: string | null;
  project_id: string; hours: number | null; hourly_rate: number | null;
};
export type BudgetData = { settings: CostSettings; rates: CostRate[]; budgets: ProjectBudget[]; usage: UsageEntry[] };

const round = (v: number) => Math.round(v * 100) / 100;
export const money = (v: number) => `${v < 0 ? '−' : ''}NPR ${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
export const hoursText = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(round(v))}h`;
export const nameKey = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();

/** Hourly cost by Taskmandu employee id first, then by name. Null when no rate is set. */
export function hourlyFor(rates: CostRate[], employeeId?: string | null, name?: string | null): number | null {
  const rate = (employeeId ? rates.find((r) => r.employee_id === employeeId) : undefined)
    ?? (name ? rates.find((r) => nameKey(r.name) === nameKey(name)) : undefined);
  return rate?.hourly_rate ?? null;
}

/** Same sum the server freezes on approval: contingency is added to both hours and cost. */
export function estimate(rates: CostRate[], lines: BudgetLine[], contingencyPercent: number) {
  let hours = 0; let cost = 0; const missing = new Set<string>();
  const priced = lines.map((line) => {
    const hourly = hourlyFor(rates, line.employee_id, line.person);
    const h = Number(line.hours) || 0;
    if (hourly === null && h > 0) missing.add(line.person.trim() || 'lines with no person');
    hours += h; cost += h * (hourly ?? 0);
    return { ...line, hours: h, hourly_rate: hourly };
  });
  const factor = 1 + (Number(contingencyPercent) || 0) / 100;
  return { lines: priced, labour: round(cost), hours: round(hours * factor), amount: round(cost * factor), missing: [...missing] };
}

/** The budget in force: the latest approved revision. */
export function currentBudget(budgets: ProjectBudget[], projectId: string): ProjectBudget | null {
  return budgets.filter((b) => b.project_id === projectId && b.status === 'approved').sort((a, b) => b.revision - a.revision)[0] ?? null;
}

/**
 * Hours and cost that weekly plans put on one project, from the weeks ending on or after `since`.
 * An assignment carried over to a later week is counted once, at its latest estimate.
 */
export function projectUsage(entries: UsageEntry[], projectId: string, since?: string | null, planId?: number) {
  const mine = entries.filter((e) => e.project_id === projectId);
  const replaced = new Set(mine.filter((e) => e.carried_from && e.hours !== null).map((e) => e.carried_from));
  const total = { hours: 0, cost: 0, planHours: 0, planCost: 0, movedHours: 0, noRateHours: 0, noHoursCount: 0 };
  mine.forEach((e) => {
    if (replaced.has(e.uid)) { if (e.plan_id === planId) total.movedHours += e.hours ?? 0; return; }
    if (since && e.week_end < since) return;
    if (e.hours === null) { total.noHoursCount += 1; return; }
    const cost = e.hours * (e.hourly_rate ?? 0);
    total.hours += e.hours; total.cost += cost;
    if (e.hourly_rate === null) total.noRateHours += e.hours;
    if (e.plan_id === planId) { total.planHours += e.hours; total.planCost += cost; }
  });
  return total;
}

export function isOver(budget: ProjectBudget, used: { hours: number; cost: number }): boolean {
  return used.hours > (budget.approved_hours ?? 0) + 0.001 || used.cost > (budget.approved_amount ?? 0) + 0.5;
}
