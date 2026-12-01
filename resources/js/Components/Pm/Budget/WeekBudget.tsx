import { currentBudget, hourlyFor, hoursText, isOver, money, projectUsage, type BudgetData, type UsageEntry } from '../../../lib/pmBudget';
import type { WeeklyPlanTicketInput } from '../../../types/pm';

export type WeekContext = {
  tickets: WeeklyPlanTicketInput[]; planId: number | null; editable: boolean; weekStart: string; weekEnd: string;
};

/** Approved, used and remaining for every business that has an assignment in the open week. Shown by WeekLenses. */
export function weekBudgetRows(data: BudgetData, week: WeekContext) {
  // An unsaved week has no id yet; -1 marks its rows.
  const planId = week.planId ?? -1;
  // While the week is editable, count what is on screen in place of its saved copy.
  const entries: UsageEntry[] = !week.editable ? data.usage : [
    ...data.usage.filter((e) => e.plan_id !== planId),
    ...week.tickets.filter((t) => t.project_id).map((t) => ({
      plan_id: planId, week_start: week.weekStart, week_end: week.weekEnd, uid: t.uid, carried_from: t.carried_from ?? null,
      project_id: t.project_id as string, hours: t.estimate_hours === null ? null : Number(t.estimate_hours),
      hourly_rate: hourlyFor(data.rates, t.assignee_employee_id),
    })),
  ];
  const projects = new Map<string, string>();
  week.tickets.forEach((t) => { if (t.project_id) projects.set(t.project_id, t.project_name ?? 'Project'); });

  return [...projects.entries()].map(([id, name]) => {
    const budget = currentBudget(data.budgets, id);
    const used = projectUsage(entries, id, budget?.start_date, planId);
    const skipped = Boolean(budget?.start_date && week.weekEnd < budget.start_date);
    // Everything assigned to this business in the open week, whether or not the budget counts it.
    const thisWeek = entries.filter((e) => e.project_id === id && e.plan_id === planId && e.hours !== null)
      .reduce((sum, e) => ({ hours: sum.hours + (e.hours ?? 0), cost: sum.cost + (e.hours ?? 0) * (e.hourly_rate ?? 0) }), { hours: 0, cost: 0 });
    return { id, name, budget, used, thisWeek, skipped, over: budget ? isOver(budget, used) : false };
  });
}
