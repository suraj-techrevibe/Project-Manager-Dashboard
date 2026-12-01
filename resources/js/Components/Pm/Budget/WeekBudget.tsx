import { currentBudget, hourlyFor, hoursText, isOver, money, projectUsage, type BudgetData, type UsageEntry } from '../../../lib/pmBudget';
import type { WeeklyPlanTicketInput } from '../../../types/pm';

export type WeekContext = {
  tickets: WeeklyPlanTicketInput[]; planId: number | null; editable: boolean; weekStart: string; weekEnd: string;
};

/** Approved, used and remaining for every business that has an assignment in the open week. */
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

export default function WeekBudget({ data, week }: { data: BudgetData; week: WeekContext }) {
  const rows = weekBudgetRows(data, week);
  const open = () => {
    const panel = document.getElementById('project-budgets') as HTMLDetailsElement | null;
    if (panel) { panel.open = true; panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  };

  return <section id="weekly-plan-budget" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
    <h2 className="text-sm font-semibold text-slate-900">Budget by business</h2>
    <p className="mb-3 text-xs text-slate-500">Planned hours across all weeks against the approved budget.</p>
    {rows.length === 0 && <p className="text-sm text-slate-500">Choose a project on an assignment to see its budget.</p>}
    <ul className="space-y-3">{rows.map(({ id, name, budget, used, thisWeek, skipped, over }) => {
      const pct = budget?.approved_hours ? Math.min(100, (used.hours / budget.approved_hours) * 100) : 0;
      return <li key={id} className="text-xs text-slate-600">
        <div className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-medium text-slate-800">{name}</span>{over && <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">Over budget</span>}</div>
        <p className="mt-1 flex items-baseline justify-between gap-2 rounded-md bg-slate-50 px-2 py-1 tabular-nums"><span className="font-medium text-slate-700">This week</span><span className="font-semibold text-slate-900">{hoursText(thisWeek.hours)} · {money(thisWeek.cost)}</span></p>
        {budget ? <>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full ${over ? 'bg-red-500' : 'bg-indigo-500'}`} style={{ width: `${over ? 100 : pct}%` }} /></div>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 tabular-nums">
            <dt>Approved</dt><dd className="text-right">{hoursText(budget.approved_hours ?? 0)} · {money(budget.approved_amount ?? 0)}</dd>
            <dt>Used</dt><dd className="text-right">{hoursText(used.hours)} · {money(used.cost)}</dd>
            <dt className="font-semibold text-slate-800">Remaining</dt><dd className={`text-right font-semibold ${over ? 'text-red-700' : 'text-slate-800'}`}>{hoursText((budget.approved_hours ?? 0) - used.hours)} · {money((budget.approved_amount ?? 0) - used.cost)}</dd>
          </dl>
        </> : <p className="mt-0.5">No approved budget. Planned across all weeks: {hoursText(used.hours)} · {money(used.cost)}</p>}
        {used.movedHours > 0 && <p className="mt-0.5">{hoursText(used.movedHours)} from this week carried over, counted in the later week.</p>}
        {skipped && <p className="mt-0.5 text-amber-700">This week is before the budget starts, so it is not counted.</p>}
        {used.noRateHours > 0 && <p className="mt-0.5 text-amber-700">{hoursText(used.noRateHours)} have no cost rate, so the cost is incomplete.</p>}
        {used.noHoursCount > 0 && <p className="mt-0.5 text-amber-700">{used.noHoursCount} assignment{used.noHoursCount === 1 ? ' has' : 's have'} no hours.</p>}
      </li>;
    })}</ul>
    <button type="button" className="mt-3 text-xs font-medium text-indigo-700 hover:underline" onClick={open}>Open budgets and cost rates →</button>
  </section>;
}
