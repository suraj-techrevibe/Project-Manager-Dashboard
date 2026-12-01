import { hoursText } from '../../../lib/pmBudget';
import type { WeeklyPlanTicketInput } from '../../../types/pm';

/** Hours assigned to each person in the open plan against their weekly hours. Warns when over; never blocks. */
export function personHours(tickets: WeeklyPlanTicketInput[], nameOf: (employeeId: string) => string, weeklyHours: number) {
  const byPerson = new Map<string, { name: string; hours: number }>();
  tickets.forEach((t) => {
    if (!t.assignee_employee_id) return;
    const row = byPerson.get(t.assignee_employee_id) ?? { name: nameOf(t.assignee_employee_id), hours: 0 };
    row.hours += Number(t.estimate_hours) || 0;
    byPerson.set(t.assignee_employee_id, row);
  });
  return [...byPerson.values()]
    .map((r) => ({ ...r, unused: Math.max(0, weeklyHours - r.hours), over: Math.max(0, r.hours - weeklyHours) }))
    .sort((a, b) => b.hours - a.hours);
}

export default function PersonHours({ tickets, nameOf, weeklyHours }: { tickets: WeeklyPlanTicketInput[]; nameOf: (employeeId: string) => string; weeklyHours: number }) {
  const rows = personHours(tickets, nameOf, weeklyHours);
  const overCount = rows.filter((r) => r.over > 0).length;
  return <section id="weekly-plan-hours" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
    <h2 className="text-sm font-semibold text-slate-900">Hours per person</h2>
    <p className="mb-3 text-xs text-slate-500">Estimated hours in this plan against {hoursText(weeklyHours)} a week.</p>
    {rows.length === 0 ? <p className="text-sm text-slate-500">Choose an assignee and hours on an assignment.</p> : <ul className="space-y-2.5">{rows.map((r) => {
      const pct = Math.min(100, (r.hours / weeklyHours) * 100);
      return <li key={r.name}>
        <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium text-slate-800">{r.name}</span><span className={`shrink-0 text-xs tabular-nums ${r.over > 0 ? 'font-semibold text-red-700' : 'text-slate-700'}`}>{hoursText(r.hours)} / {hoursText(weeklyHours)}</span></div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full ${r.over > 0 ? 'bg-red-500' : 'bg-indigo-500'}`} style={{ width: `${pct}%` }} /></div>
        <p className={`mt-0.5 text-[11px] ${r.over > 0 ? 'font-medium text-red-700' : 'text-slate-500'}`}>{r.over > 0 ? `Over by ${hoursText(r.over)}. You can still save.` : `${hoursText(r.unused)} unused`}</p>
      </li>;
    })}</ul>}
    {overCount > 0 && <p role="status" className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-800">{overCount} {overCount === 1 ? 'person has' : 'people have'} more than {hoursText(weeklyHours)} assigned. This is a warning only.</p>}
  </section>;
}
