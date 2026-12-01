import { hoursText, money } from '../../../lib/pmBudget';
import type { WeeklyPlanTicketInput } from '../../../types/pm';
import type { weekBudgetRows } from './WeekBudget';

export type LensPerson = { id: string; name: string; existing: number };
export type Selection = { person: string | null; biz: string | null };
export const NO_PROJECT = '__none';
type BudgetRow = ReturnType<typeof weekBudgetRows>[number];
type Line = { person: string; biz: string; hours: number; cost: number; noRate: boolean };

/** One line per assignment, with hours and cost. Everything on this tab is summed from these lines. */
export function planLines(tickets: WeeklyPlanTicketInput[], rateOf: (t: WeeklyPlanTicketInput, i: number) => number | null): Line[] {
  return tickets.map((t, i) => {
    const hours = Number(t.estimate_hours) || 0; const rate = rateOf(t, i);
    return { person: t.assignee_employee_id, biz: t.project_id ?? NO_PROJECT, hours, cost: hours * (rate ?? 0), noRate: hours > 0 && !!t.assignee_employee_id && rate === null };
  });
}

const sum = (lines: Line[]) => lines.reduce((a, l) => ({ hours: a.hours + l.hours, cost: a.cost + l.cost }), { hours: 0, cost: 0 });
const row = 'w-full rounded-lg border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400';
const idle = 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50';
const picked = 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-300';

/** The two linked views of one plan: who the hours fall on, and which business they are for. Click either to filter the list. */
export default function WeekLenses({ lines, people, weeklyHours, budgetRows, businessNames, sel, onSelect }: {
  lines: Line[]; people: LensPerson[]; weeklyHours: number; budgetRows: BudgetRow[]; businessNames: Map<string, string>;
  sel: Selection; onSelect: (next: Selection) => void;
}) {
  const toggle = (key: 'person' | 'biz', id: string) => onSelect({ ...sel, [key]: sel[key] === id ? null : id });

  // Each side is counted within the other side's selection, so the two always agree.
  const peopleRows = people.map((p) => {
    const mine = lines.filter((l) => l.person === p.id);
    return { ...p, all: sum(mine).hours, inView: sum(mine.filter((l) => !sel.biz || l.biz === sel.biz)) };
  }).filter((p) => p.all > 0 || !sel.biz).sort((a, b) => b.all - a.all || a.name.localeCompare(b.name));

  const bizIds = [...new Set(lines.map((l) => l.biz))];
  const bizRows = bizIds.map((id) => {
    const mine = lines.filter((l) => l.biz === id);
    return {
      id, name: id === NO_PROJECT ? 'No project' : businessNames.get(id) ?? 'Project', all: sum(mine),
      inView: sum(mine.filter((l) => !sel.person || l.person === sel.person)), noRate: mine.some((l) => l.noRate),
      budget: budgetRows.find((b) => b.id === id) ?? null,
    };
  }).filter((b) => !sel.person || b.inView.hours > 0 || b.all.hours === 0).sort((a, b) => b.all.hours - a.all.hours);

  const bizName = sel.biz ? (sel.biz === NO_PROJECT ? 'No project' : businessNames.get(sel.biz) ?? 'this business') : '';
  const personName = sel.person ? people.find((p) => p.id === sel.person)?.name ?? '' : '';

  return <div className="grid gap-4 md:grid-cols-2">
    <section aria-label="Hours per person" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <h2 className="text-sm font-semibold text-slate-900">Who</h2>
      <p className="mb-3 text-xs text-slate-500">{sel.biz ? `Hours for ${bizName}, out of each person's plan.` : `Plan hours against ${hoursText(weeklyHours)} a week. Click a person to see their tasks.`}</p>
      {peopleRows.length === 0 ? <p className="text-sm text-slate-500">Choose an assignee and hours on an assignment.</p> : <ul className="space-y-2">{peopleRows.map((p) => {
        const over = Math.max(0, p.all - weeklyHours);
        const pct = Math.min(100, (p.all / weeklyHours) * 100); const exPct = Math.min(100 - pct, (p.existing / weeklyHours) * 100);
        const shown = sel.biz ? p.inView.hours : p.all;
        return <li key={p.id}><button type="button" aria-pressed={sel.person === p.id} onClick={() => toggle('person', p.id)} className={`${row} ${sel.person === p.id ? picked : idle} ${p.all === 0 ? 'opacity-70' : ''}`}>
          <span className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium text-slate-800">{p.name}</span>
            <span className={`shrink-0 text-xs tabular-nums ${over > 0 ? 'font-semibold text-red-700' : 'text-slate-700'}`}>{sel.biz ? hoursText(shown) : `${hoursText(p.all)} / ${hoursText(weeklyHours)}`}</span></span>
          <span className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={over > 0 ? 'bg-red-500' : 'bg-indigo-500'} style={{ width: `${sel.biz ? Math.min(100, (shown / weeklyHours) * 100) : pct}%` }} />{!sel.biz && <span className="bg-slate-300" style={{ width: `${exPct}%` }} />}</span>
          <span className={`mt-0.5 block text-[11px] ${over > 0 && !sel.biz ? 'font-medium text-red-700' : 'text-slate-500'}`}>
            {sel.biz ? `of ${hoursText(p.all)} in this plan · ${money(p.inView.cost)}`
              : over > 0 ? `Over by ${hoursText(over)}. You can still save.`
              : `${hoursText(weeklyHours - p.all)} unused${p.existing > 0 ? ` · ${hoursText(p.existing)} already due in Taskmandu` : ''}`}
          </span>
        </button></li>;
      })}</ul>}
    </section>

    <section aria-label="Hours and cost per business" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <h2 className="text-sm font-semibold text-slate-900">Where</h2>
      <p className="mb-3 text-xs text-slate-500">{sel.person ? `${personName}'s hours by business.` : 'Hours and cost this week for each business. Click one to see its tasks.'}</p>
      {bizRows.length === 0 ? <p className="text-sm text-slate-500">Choose a project on an assignment to see its hours and budget.</p> : <ul className="space-y-2">{bizRows.map((b) => {
        const bud = b.budget?.budget ?? null; const used = b.budget?.used; const over = b.budget?.over ?? false;
        const pct = bud?.approved_hours && used ? Math.min(100, (used.hours / bud.approved_hours) * 100) : 0;
        const shown = sel.person ? b.inView : b.all;
        return <li key={b.id}><button type="button" aria-pressed={sel.biz === b.id} onClick={() => toggle('biz', b.id)} className={`${row} ${sel.biz === b.id ? picked : idle}`}>
          <span className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium text-slate-800">{b.name}</span>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-900">{hoursText(shown.hours)} · {money(shown.cost)}</span></span>
          {sel.person ? <span className="mt-0.5 block text-[11px] text-slate-500">of {hoursText(b.all.hours)} · {money(b.all.cost)} for this business</span> : bud && used ? <>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full ${over ? 'bg-red-500' : 'bg-indigo-500'}`} style={{ width: `${over ? 100 : pct}%` }} /></span>
            <span className={`mt-0.5 block text-[11px] ${over ? 'font-medium text-red-700' : 'text-slate-500'}`}>{over ? 'Over budget. ' : ''}Budget left {hoursText((bud.approved_hours ?? 0) - used.hours)} · {money((bud.approved_amount ?? 0) - used.cost)} (across all weeks)</span>
          </> : b.id !== NO_PROJECT ? <span className="mt-0.5 block text-[11px] text-slate-500">No approved budget yet</span> : null}
          {b.noRate && <span className="mt-0.5 block text-[11px] text-amber-700">Some hours have no cost rate, so the cost is incomplete.</span>}
          {b.budget?.skipped && !sel.person && <span className="mt-0.5 block text-[11px] text-amber-700">This week is before the budget starts, so it is not counted against it.</span>}
        </button></li>;
      })}</ul>}
    </section>
  </div>;
}
