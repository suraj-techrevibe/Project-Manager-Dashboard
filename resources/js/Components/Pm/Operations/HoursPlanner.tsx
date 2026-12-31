import { useRef, useState } from 'react';
import PopupForm from './PopupForm';
import { pmApi } from '../../../lib/pmApi';
import { DEFAULT_NPR_PER_AUD, aud, audRate, averageRate, hoursShort, ownerOf, priceNeeded, suggestHours, taskHours, taskOwner } from '../../../lib/goalBudget';
import type { Staff } from '../../../lib/pmPlan';
import type { PmGoalBudget, PmOperationGoal, PmOperationPlan, PmRoadmapItem } from '../../../types/pm';

const input = 'w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500';
type Row = { who: string; hours: string };

/** Play with the money and see the hours it buys. Nothing changes until Save. */
export default function HoursPlanner({ goal, plans, tasks, people, onClose, onSaved }: {
  goal: PmOperationGoal; plans: PmOperationPlan[]; tasks: PmRoadmapItem[]; people: Staff[]; onClose: () => void; onSaved: () => void;
}) {
  const b = goal.budget;
  const paid = people.filter((s) => s.monthly > 0);
  const [price, setPrice] = useState(b ? String(b.price) : '');
  const [margin, setMargin] = useState(String(b?.margin_pct ?? 40));
  const [other, setOther] = useState(b?.other_costs != null ? String(b.other_costs) : '');
  const [fx, setFx] = useState(String(b?.npr_per_aud ?? DEFAULT_NPR_PER_AUD));
  const [gstIncluded, setGstIncluded] = useState(b?.gst_included ?? true);
  const [buffer, setBuffer] = useState('10');
  const [edits, setEdits] = useState<Record<number, Row>>({});
  const [saving, setSaving] = useState(false);
  const [closed, setClosed] = useState<number[]>([]);
  const [error, setError] = useState('');
  const budgetStart = useRef(JSON.stringify([price, margin, other, fx, gstIncluded]));
  const budgetChanged = JSON.stringify([price, margin, other, fx, gstIncluded]) !== budgetStart.current;

  const rows = tasks.map((m) => {
    // Finished, archived and Taskmandu tasks keep their hours; change those on the task itself.
    const fixed = m.status === 'completed' || !!m.task || !!plans.find((p) => p.id === m.plan_id)?.archived_at;
    const saved = { who: ownerOf(m, paid)?.id ?? '', hours: taskHours(m) ? String(taskHours(m)) : '' };
    const now = edits[m.id] ?? saved;
    const person = paid.find((s) => s.id === now.who);
    const perHour = person ? audRate(person, Number(fx)) : averageRate(paid, Number(fx));
    const hours = Math.max(0, Number(now.hours) || 0);
    return { m, fixed, saved, now, hours, rate: perHour, cost: hours * perHour, changed: now.who !== saved.who || now.hours !== saved.hours };
  });

  const net = (Number(price) || 0) / (gstIncluded ? 1.1 : 1);
  const otherCost = Number(other) || 0;
  const labour = net * (1 - (Number(margin) || 0) / 100) - otherCost;
  const average = averageRate(paid, Number(fx));
  const maxHours = average > 0 && labour > 0 ? labour / average : 0;
  const planned = rows.reduce((n, r) => n + r.hours, 0);
  const plannedCost = rows.reduce((n, r) => n + r.cost, 0);
  const heading = net > 0 ? (net - otherCost - plannedCost) / net * 100 : 0;
  const needed = priceNeeded(otherCost + plannedCost, Number(margin) || 0, gstIncluded);
  const fixedCost = rows.filter((r) => r.fixed).reduce((n, r) => n + r.cost, 0);
  const open = rows.filter((r) => !r.fixed);
  const suggested = suggestHours(open, labour * (1 - Math.min(100, Math.max(0, Number(buffer) || 0)) / 100) - fixedCost);
  const suggestion = new Map(open.map((r, i) => [r.m.id, suggested[i]]));
  const groups = plans
    .map((plan) => ({ plan, list: rows.filter((r) => r.m.plan_id === plan.id).sort((a, b) => a.m.sequence - b.m.sequence) }))
    .filter((g) => g.list.length);
  const set = (id: number, row: Row) => setEdits((e) => ({ ...e, [id]: row }));

  const advice: string[] = [];
  if (!paid.length) advice.push('No staff costs are set, so hours cannot be worked out. Add them in Plan manager → Staff rates.');
  else if (!Number(price)) advice.push('Enter a price to see how many hours it allows.');
  else if (labour <= 0) advice.push(`Nothing is left for labour. Charge at least ${needed != null ? aud(needed) : '—'} or lower the margin or other costs.`);
  else if (plannedCost > labour + 0.005) {
    advice.push(`The tasks need ${hoursShort(planned)} hours but your margin allows about ${hoursShort(maxHours)}.`);
    if (needed != null) advice.push(`To keep these hours and your ${margin}% margin, charge at least ${aud(needed)}.`);
    advice.push(`At the current price these hours give a ${hoursShort(heading)}% margin.`);
    advice.push('Only lower the hours if the work really can be done in less, or the scope shrinks.');
  } else advice.push(`These hours fit. About ${hoursShort((labour - plannedCost) / average)} hours are still spare before you drop below ${margin}%. Spare money is not a reason to stretch the work.`);

  const save = async () => {
    const changed = rows.filter((r) => !r.fixed && r.changed);
    if (budgetChanged && price !== '' && !(Number(fx) > 0)) return setError('Enter the exchange rate.');
    setSaving(true); setError('');
    try {
      if (budgetChanged && price !== '') {
        const budget: PmGoalBudget = { price: Number(price), gst_included: gstIncluded, margin_pct: Number(margin) || 0, other_costs: other === '' ? null : Number(other), npr_per_aud: Number(fx) };
        await pmApi.updateOperationGoal(goal.id, { title: goal.title, budget });
      }
      for (const r of changed) {
        const person = paid.find((s) => s.id === r.now.who);
        const owner = r.now.who === r.saved.who ? {} : { owner_id: person?.id ?? null, owner_name: person?.name ?? null };
        await pmApi.updateRoadmapItem(r.m.plan_id, r.m.id, { task_details: { ...(r.m.task_details ?? {}), ...owner, estimate_hours: r.now.hours === '' ? null : r.hours } });
      }
      onSaved();
    } catch (e: any) { setError(e?.response?.data?.message || 'Unable to save. Some changes may already be saved.'); }
    finally { setSaving(false); }
  };

  const number = (label: string, value: string, set_: (v: string) => void, max?: number) => <label className="text-xs text-slate-600">{label}
    <input type="number" min={0} max={max} step="any" className={input} value={value} onChange={(e) => set_(e.target.value)}/></label>;
  const stat = (label: string, value: string, bad = false) => <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">{label}</div><div className={`text-lg font-semibold tabular-nums ${bad ? 'text-rose-700' : 'text-slate-900'}`}>{value}</div></div>;

  return <PopupForm title={`Plan hours: ${goal.title}`} dirty={budgetChanged || rows.some((r) => r.changed)} saving={saving} saveLabel="Save to goal and tasks" error={error} onSave={() => void save()} onClose={onClose}>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {number('Price (A$)', price, setPrice)}
      {number('Other costs (A$)', other, setOther)}
      {number('NPR per A$1', fx, setFx)}
      <label className="col-span-2 text-xs text-slate-600">Margin to keep: <b>{margin || 0}%</b>
        <input type="range" min={0} max={90} step={1} className="w-full accent-indigo-600" value={Number(margin) || 0} onChange={(e) => setMargin(e.target.value)}/></label>
      {number('Hold back for rework (%)', buffer, setBuffer, 100)}
      <label className="col-span-2 flex items-center gap-2 text-xs text-slate-600 sm:col-span-3"><input type="checkbox" checked={gstIncluded} onChange={(e) => setGstIncluded(e.target.checked)}/>Price includes GST</label>
    </div>

    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stat('Money for labour', aud(labour), labour < 0)}
      {stat('Most hours allowed', hoursShort(maxHours))}
      {stat('Hours on tasks', hoursShort(planned), plannedCost > labour + 0.005)}
      {stat('Margin you get', `${hoursShort(heading)}%`, heading < (Number(margin) || 0) - 0.05)}
    </div>
    <ul className="mt-2 list-disc space-y-1 rounded-lg bg-amber-50 py-2 pl-6 pr-3 text-sm text-amber-900">{advice.map((a) => <li key={a}>{a}</li>)}</ul>
    {paid.length > 0 && <p className="mt-2 text-xs text-slate-500">If one person did all of it: {paid.map((s) => `${s.name} ${hoursShort(labour > 0 && audRate(s, Number(fx)) > 0 ? labour / audRate(s, Number(fx)) : 0)}h`).join(' · ')}</p>}

    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-slate-900">Tasks ({rows.length})</h4>
      <span className="flex gap-2">
        <button type="button" className="rounded-md border border-indigo-300 px-2 py-1 text-xs font-semibold text-indigo-700 disabled:opacity-40" disabled={!suggested.some((h) => h > 0)}
          onClick={() => setEdits((e) => ({ ...e, ...Object.fromEntries(open.map((r, i) => [r.m.id, { who: r.now.who, hours: String(suggested[i]) }])) }))}>Use suggested hours</button>
        <button type="button" className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600" onClick={() => setEdits({})}>Reset tasks</button>
      </span>
    </div>
    {!rows.length && <p className="mt-2 text-sm text-slate-500">No tasks are tagged to this goal yet.</p>}
    <div className="mt-2 space-y-2">{groups.map(({ plan, list }) => {
      const shown = !closed.includes(plan.id);
      const hours = list.reduce((n, r) => n + r.hours, 0);
      const cost = list.reduce((n, r) => n + r.cost, 0);
      const suggest = list.reduce((n, r) => n + (r.fixed ? r.hours : suggestion.get(r.m.id) ?? 0), 0);
      return <section key={plan.id} className="rounded-xl border border-slate-200">
        <button type="button" aria-expanded={shown} onClick={() => setClosed((c) => shown ? [...c, plan.id] : c.filter((id) => id !== plan.id))} className="flex w-full flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-left">
          <span className="text-sm font-semibold text-slate-800"><span className="mr-2 inline-block w-3 text-slate-400">{shown ? '▾' : '▸'}</span>{plan.title}</span>
          <span className="text-xs tabular-nums text-slate-500">{list.length} task{list.length === 1 ? '' : 's'} · {hoursShort(hours)}h · <b className="text-slate-900">cost {aud(cost)}</b> · suggest {hoursShort(suggest)}h</span>
        </button>
        {shown && <ul className="divide-y divide-slate-100 border-t border-slate-100 px-3">{list.map((r) => <li key={r.m.id} className="grid grid-cols-[1fr_auto] items-center gap-2 py-1.5 sm:grid-cols-[minmax(0,1fr)_150px_80px_80px]">
      <span className="col-span-2 text-sm text-slate-800 sm:col-span-1">{r.m.title}{r.fixed && <span className="block text-xs text-slate-400">{r.m.status === 'completed' ? 'Done' : 'In Taskmandu'}{taskOwner(r.m) ? ` · ${taskOwner(r.m)}` : ''}</span>}</span>
      <select aria-label={`Person: ${r.m.title}`} className={input} disabled={r.fixed} value={r.now.who} onChange={(e) => set(r.m.id, { ...r.now, who: e.target.value })}><option value="">Anyone (average)</option>{paid.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <input aria-label={`Hours: ${r.m.title}`} type="number" min={0} max={1000} step={0.5} className={input} disabled={r.fixed} value={r.now.hours} onChange={(e) => set(r.m.id, { ...r.now, hours: e.target.value })}/>
      <span className="text-right text-xs tabular-nums text-slate-500">{r.fixed ? aud(r.cost) : `suggest ${hoursShort(suggestion.get(r.m.id) ?? 0)}h`}</span>
    </li>)}</ul>}
      </section>;
    })}</div>
    {groups.length > 0 && <p className="mt-2 text-right text-sm font-semibold tabular-nums text-slate-900">All plans: {hoursShort(planned)}h · cost {aud(plannedCost)} labour{otherCost > 0 ? ` + ${aud(otherCost)} other = ${aud(plannedCost + otherCost)}` : ''}</p>}
  </PopupForm>;
}
