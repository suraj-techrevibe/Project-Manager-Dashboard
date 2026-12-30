/**
 * Money and hours for a goal that has a price. Price is in A$; staff costs are the Plan manager's monthly
 * NPR costs, turned into A$ with the goal's own rate. "Used" means the estimated hours of completed tasks.
 */
import type { PmGoalBudget, PmOperationPlan, PmRoadmapItem } from '../types/pm';
import { rate, sameName, type Staff } from './pmPlan';

export const DEFAULT_NPR_PER_AUD = 97.4;
const WARN_AT = 0.8;

export const goalTasks = (goalId: number, plans: PmOperationPlan[]) => plans
  .filter((p) => !['rejected', 'archived'].includes(p.status))
  .flatMap((p) => p.roadmap_items ?? [])
  .filter((m) => m.goal_id === goalId && m.status !== 'cancelled');

/** Once a task is in Taskmandu its own hours and owner win; before that, what was typed on the plan task. */
export const taskHours = (m: PmRoadmapItem) => Number(m.task?.estimated_hours || m.task_details?.estimate_hours || 0);
export const taskOwner = (m: PmRoadmapItem) => m.task?.assignee || m.task_details?.owner_name || '';

export function ownerOf(m: PmRoadmapItem, staff: Staff[]): Staff | undefined {
  const name = taskOwner(m);
  const byId = !m.task && m.task_details?.owner_id ? staff.find((s) => s.id === m.task_details!.owner_id) : undefined;
  if (byId || !name) return byId;
  const exact = staff.find((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (exact) return exact;
  const close = staff.filter((s) => sameName(s.name, name));
  return close.length === 1 ? close[0] : undefined;
}

export type GoalMoney = ReturnType<typeof goalMoney>;

export function goalMoney(budget: PmGoalBudget, tasks: PmRoadmapItem[], staff: Staff[]) {
  const net = budget.gst_included ? budget.price / 1.1 : budget.price;
  const gst = budget.gst_included ? budget.price - net : 0;
  const margin = net * budget.margin_pct / 100;
  const spendable = net - margin;
  const other = budget.other_costs ?? 0;
  const labourBudget = spendable - other;

  const paid = staff.filter((s) => s.monthly > 0);
  const average = paid.length ? paid.reduce((n, s) => n + rate(s), 0) / paid.length / budget.npr_per_aud : 0;
  const priced = tasks.map((m) => {
    const person = ownerOf(m, paid);
    const hours = taskHours(m);
    return { done: m.status === 'completed', hours, cost: hours * (person ? rate(person) / budget.npr_per_aud : average), known: !!person };
  });
  const sum = (list: typeof priced, key: 'hours' | 'cost') => list.reduce((n, x) => n + x[key], 0);
  const done = priced.filter((x) => x.done);
  const plannedLabour = sum(priced, 'cost');
  const usedLabour = sum(done, 'cost');
  const heading = net > 0 ? (net - other - plannedLabour) / net * 100 : 0;

  const warnings: string[] = [];
  if (!average) warnings.push('No staff costs are set. Add them in Plan manager → Staff rates, or labour shows as A$0.');
  if (labourBudget < 0) warnings.push('Other costs alone are more than you can spend.');
  else if (plannedLabour > labourBudget) warnings.push(`Planned hours break the target margin by A$${(plannedLabour - labourBudget).toFixed(2)}.`);
  if (labourBudget > 0 && usedLabour >= labourBudget * WARN_AT) warnings.push(`${Math.round(usedLabour / labourBudget * 100)}% of the labour money is used.`);
  const noHours = priced.filter((x) => !x.hours).length;
  if (noHours) warnings.push(`${noHours} task${noHours === 1 ? ' has' : 's have'} no hours, so the margin looks better than it will be.`);
  const noPerson = priced.filter((x) => x.hours && !x.known).length;
  if (noPerson) warnings.push(`${noPerson} task${noPerson === 1 ? ' has' : 's have'} no person with a cost, so the average rate is used.`);

  return {
    net, gst, margin, spendable, other, labourBudget, plannedLabour, usedLabour,
    spent: other + usedLabour, heading,
    hoursUsed: sum(done, 'hours'), hoursPlanned: sum(priced, 'hours'),
    hoursAvailable: average > 0 && labourBudget > 0 ? labourBudget / average : 0,
    tasks: priced.length, warnings,
  };
}

export const aud = (n: number) => `${n < 0 ? '−' : ''}A$${Math.abs(n).toLocaleString('en-AU', { minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const hoursShort = (n: number) => `${Math.round(n * 10) / 10}`;

/** A$ per hour for one person, and the average over everyone who has a cost. */
export const audRate = (s: Staff, nprPerAud: number) => (nprPerAud > 0 ? rate(s) / nprPerAud : 0);
export const averageRate = (staff: Staff[], nprPerAud: number) => {
  const paid = staff.filter((s) => s.monthly > 0);
  return paid.length ? paid.reduce((n, s) => n + audRate(s, nprPerAud), 0) / paid.length : 0;
};

/**
 * Splits the money for the open tasks, keeping their relative sizes (a task with no hours counts as an
 * average one). Rounded down to half hours so the suggestion never goes over.
 */
export function suggestHours(rows: { hours: number; rate: number }[], money: number): number[] {
  const known = rows.filter((r) => r.hours > 0);
  const typical = known.length ? known.reduce((n, r) => n + r.hours, 0) / known.length : 1;
  const weights = rows.map((r) => r.hours || typical);
  const total = rows.reduce((n, r, i) => n + weights[i] * r.rate, 0);
  if (money <= 0 || total <= 0) return rows.map(() => 0);
  return weights.map((w) => Math.floor((money / total) * w * 2) / 2);
}

/** Lowest price that keeps the target margin with these costs; null when no price can (100% margin). */
export function priceNeeded(costs: number, marginPct: number, gstIncluded: boolean): number | null {
  if (marginPct >= 100) return null;
  const net = costs / (1 - marginPct / 100);
  return gstIncluded ? net * 1.1 : net;
}
