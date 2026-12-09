import { useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { dn, shown } from '../../../lib/pmPlan';
import { planAll } from './actions';
import { inputCls, muted, type Props } from './shared';

/** Plan every backlog task of one project into a chosen week in one go. */
export default function PlanAll({ api, ctx, pid }: Pick<Props, 'api' | 'ctx'> & { pid: number }) {
  const backlog = ctx.doc.tasks.filter((t) => t.pid === pid && shown(ctx, t) === 'backlog');
  const weeks = ctx.doc.plans.filter((p) => p.status !== 'closed').sort((a, b) => a.start.localeCompare(b.start));
  const [week, setWeek] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  if (!backlog.length) return <span className={muted}>No backlog to plan</span>;
  if (!weeks.length) return <span className={muted}>Create a week first</span>;
  const go = () => { const w = weeks.find((p) => p.id === +week); if (!w) return;
    const noOwner = backlog.filter((t) => !t.who).length;
    planAll(api, backlog.map((t) => t.id), w.id);
    setMsg(`${backlog.length} task${backlog.length === 1 ? '' : 's'} added to ${w.name}${noOwner ? `. ${noOwner} still need an owner` : ''}.`); setWeek(''); };
  return <span className="flex flex-wrap items-center gap-1.5">
    <select aria-label={`Week to plan all ${backlog.length} backlog tasks into`} className={`${inputCls} !py-1 text-xs`} value={week} onChange={(e) => { setWeek(e.target.value); setMsg(null); }}>
      <option value="">Plan all {backlog.length} backlog into…</option>{weeks.map((p) => <option key={p.id} value={p.id}>{p.name} · {dn(p.start)}</option>)}</select>
    <button type="button" className={btnSecondary} disabled={!week} onClick={go} title="Adds every backlog task of this project to that week with its full estimate">Plan all</button>
    {msg && <span role="status" className="text-xs text-emerald-700">{msg}</span>}
  </span>;
}
