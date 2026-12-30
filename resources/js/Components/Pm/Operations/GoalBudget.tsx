import { aud, hoursShort, type GoalMoney } from '../../../lib/goalBudget';
import type { PmGoalBudget } from '../../../types/pm';

/** The money box on a goal. */
export default function GoalBudget({ budget, money: m }: { budget: PmGoalBudget; money: GoalMoney }) {
  const short = m.heading < budget.margin_pct - 0.05;
  const rows: [string, string][] = [
    ['Price', aud(budget.price)],
    ['Less GST', aud(m.gst)],
    ['Net', aud(m.net)],
    [`Margin to keep (${budget.margin_pct}%)`, aud(m.margin)],
    ['Most you can spend', aud(m.spendable)],
    ['Other costs', aud(m.other)],
    ['Left for labour', aud(m.labourBudget)],
  ];
  const facts: [string, string, boolean?][] = [
    ['Spent so far', `${aud(m.spent)} of ${aud(m.spendable)}`, m.spent > m.spendable],
    ['Margin heading for', `${hoursShort(m.heading)}% (target ${budget.margin_pct}%)`, short],
    ['Hours used', `${hoursShort(m.hoursUsed)} of ${hoursShort(m.hoursAvailable)} available`, m.hoursUsed > m.hoursAvailable],
    ['Hours on tasks', `${hoursShort(m.hoursPlanned)} across ${m.tasks} task${m.tasks === 1 ? '' : 's'}`, m.hoursPlanned > m.hoursAvailable],
  ];
  const used = m.spendable > 0 ? Math.min(100, m.spent / m.spendable * 100) : 0;

  return <section aria-label="Goal budget" className="rounded-xl border border-slate-200 bg-slate-50 p-3">
    <h4 className="mb-2 text-sm font-semibold text-slate-900">Budget</h4>
    <div className="grid gap-4 md:grid-cols-2">
      <dl className="text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-slate-200 py-1 last:border-0 last:font-semibold"><dt className="text-slate-600">{k}</dt><dd className="tabular-nums text-slate-900">{v}</dd></div>)}</dl>
      <div>
        <dl className="text-sm">{facts.map(([k, v, bad]) => <div key={k} className="flex justify-between gap-3 py-1"><dt className="text-slate-600">{k}</dt><dd className={`text-right font-semibold tabular-nums ${bad ? 'text-rose-700' : 'text-slate-900'}`}>{v}</dd></div>)}</dl>
        <div role="progressbar" aria-label="Spent" aria-valuenow={Math.round(used)} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${used >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${used}%` }}/></div>
      </div>
    </div>
    {m.warnings.length > 0 && <ul className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{m.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
    <p className="mt-2 text-xs text-slate-500">Labour is hours × each person's monthly cost, at NPR {budget.npr_per_aud} per A$1. Used means the estimated hours of completed tasks.</p>
  </section>;
}
