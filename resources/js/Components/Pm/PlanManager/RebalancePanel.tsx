import { useMemo } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { dn, hr, labelOf, type Ctx, type Plan } from '../../../lib/pmPlan';
import { rebalance } from '../../../lib/rebalance';
import { applyRebalance } from './planOps';
import { Card, H2, muted } from './shared';
import type { PlanApi } from './usePlanManager';

/** Preview of "Make room": who keeps what, what moves to which week. Nothing changes until Apply. */
export default function RebalancePanel({ api, ctx, plan, onClose, setMsg }: { api: PlanApi; ctx: Ctx; plan: Plan; onClose: () => void; setMsg: (m: string | null) => void }) {
  const r = useMemo(() => rebalance(ctx, plan.id), [ctx, plan.id]);
  const name = (id: string) => ctx.people.find((s) => s.id === id)?.name ?? 'Unassigned';
  if (!r) return null;
  const task = (id: number) => ctx.doc.tasks.find((t) => t.id === id);
  const weekName = (m: { to: number | null; toStart: string }) => (m.to != null ? ctx.doc.plans.find((x) => x.id === m.to)?.name ?? 'week' : 'New week') + ` (${dn(m.toStart)})`;
  const apply = () => { const n = applyRebalance(api, ctx, r); setMsg(`${n} task${n === 1 ? '' : 's'} moved to later weeks. Moved tasks that are in Taskmandu get their new due date in a few seconds; tasks not sent yet need Send.`); onClose(); };
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2"><H2>Make room: weekly hours from {plan.name} onward</H2><button type="button" className={btnSecondary} onClick={onClose}>Close</button></div>
    <p className={`${muted} mt-1`}>Each person is kept within their weekly hours. Started and finished work stays and counts against the hours; Important is placed before Regular; whatever does not fit moves to the next week, and on until it fits. Tasks without an owner are left alone.</p>
    {!r.moves.length ? <p className="mt-3 text-sm text-emerald-700">Everyone fits their weekly hours. Nothing needs to move.</p> : <>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-slate-500"><tr><th className="py-1 pr-3">Week</th><th className="pr-3">Person</th><th className="pr-3">Stays</th><th className="pr-3">Moving out</th><th>Moving in</th></tr></thead><tbody>
        {r.weeks.flatMap((w) => Object.entries(w.load).map(([who, l]) => <tr key={`${w.key}-${who}`} className="border-t border-slate-100"><td className="py-1 pr-3">{w.planId == null ? 'New week' : w.name} <span className="text-slate-400">{dn(w.start)}</span></td><td className="pr-3">{name(who)}</td><td className="pr-3 tabular-nums">{hr(l.stay)}</td><td className="pr-3 tabular-nums">{l.removed ? `-${hr(l.removed)}` : ''}</td><td className="tabular-nums">{l.added ? `+${hr(l.added)}` : ''}</td></tr>))}
      </tbody></table></div>
      <div className="mt-3 space-y-1 text-xs">{r.moves.slice(0, 40).map((m) => { const t = task(m.task_id); if (!t) return null; const due = r.dues[m.task_id]; return <div key={m.task_id} className="flex flex-wrap gap-x-2"><b className="font-medium text-slate-900">{t.title}</b><span className={muted}>{name(m.who)} · {hr(m.hours)} · {labelOf(t, ctx.doc.plans.find((x) => x.id === m.from))} → {weekName(m)}{due ? ` · due ${dn(due.newDue)}` : ''}</span></div>; })}{r.moves.length > 40 && <p className={muted}>and {r.moves.length - 40} more</p>}</div>
      <div className="mt-3 flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onClose}>Cancel</button><button type="button" className={btnPrimary} onClick={apply}>Move {r.moves.length} task{r.moves.length === 1 ? '' : 's'}{r.newWeeks.length ? ` and add ${r.newWeeks.length} week${r.newWeeks.length === 1 ? '' : 's'}` : ''}</button></div></>}
  </Card>;
}
