import { hr, money, num, person, planCost, planHours, rate, state, type Ctx, type ExtCard, type Plan, type Project, type Task } from '../../../lib/pmPlan';
import { muted } from './shared';

const bar = (pct: number) => (pct > 100 ? '#dc2626' : pct > 80 ? '#f59e0b' : '#16a34a');
const Chip = ({ label, value, tone = 'text-slate-900', hint }: { label: string; value: string; tone?: string; hint?: string }) =>
  <div className="min-w-[8.5rem] rounded-lg bg-slate-50 px-3 py-1.5" title={hint}><p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</p><p className={`text-sm font-semibold tabular-nums ${tone}`}>{value}</p></div>;

/** Labour cost of one project: this week, the whole project against its budget, and what has actually been logged. */
export function ProjectMoney({ ctx, plan, project, weekTasks, onEdit }: { ctx: Ctx; plan: Plan; project: Project; weekTasks: Task[]; onEdit: () => void }) {
  const live = ctx.doc.tasks.filter((t) => t.pid === project.id && state(ctx, t) !== 'cancelled');
  const wk = weekTasks.filter((t) => state(ctx, t) !== 'cancelled');
  const weekCost = wk.reduce((a, t) => a + planCost(ctx, plan, t), 0), weekHrs = wk.reduce((a, t) => a + planHours(plan, t), 0);
  const planned = live.reduce((a, t) => a + t.subs.reduce((s, u) => s + num(u.hrs), 0) * rate(person(ctx, t.who)), 0);
  const actual = live.reduce((a, t) => a + t.subs.reduce((s, u) => s + num(u.act), 0) * rate(person(ctx, t.who)), 0);
  const budget = num(project.budget), pct = budget ? Math.round((planned / budget) * 100) : 0, left = budget - planned;
  const unrated = [...new Set(wk.filter((t) => rate(person(ctx, t.who)) <= 0).map((t) => person(ctx, t.who).name))];
  return <div className="mt-2 rounded-xl border border-slate-100 p-2">
    <div className="flex flex-wrap gap-2">
      <Chip label="This week" value={money(weekCost)} hint="Hours planned this week × each person's hourly cost" />
      <Chip label="Hours this week" value={hr(weekHrs)} />
      <Chip label="Planned, whole project" value={money(planned)} hint="Every task's estimate × the owner's hourly cost" />
      {budget > 0 ? <>
        <Chip label="Budget" value={money(budget)} />
        <Chip label={left < 0 ? 'Over budget' : 'Left'} value={money(Math.abs(left))} tone={left < 0 ? 'text-red-700' : 'text-emerald-700'} />
      </> : <button type="button" className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs text-indigo-700 underline" onClick={onEdit}>No budget set. Add one</button>}
      {actual > 0 && <Chip label="Logged so far" value={money(actual)} hint="Actual hours entered × hourly cost" />}
    </div>
    {budget > 0 && <div className="mt-2"><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2" style={{ width: `${Math.min(100, pct)}%`, background: bar(pct) }} /></div>
      <p className={`${muted} mt-1`}>{pct}% of the budget is planned{weekCost > 0 ? ` · this week is ${Math.round((weekCost / budget) * 100)}% of it` : ''}</p></div>}
    {unrated.length > 0 && <p className="mt-1 text-xs text-amber-700">No cost rate for {unrated.join(', ')}, so their hours count as NPR 0. Set it in Staff rates.</p>}
  </div>;
}

/** Labour cost of one team member this week, against what their week costs, and where it goes. */
export function TeamMoney({ ctx, plan, staffId, mine, ext, targetHours, projectName }: { ctx: Ctx; plan: Plan; staffId: string; mine: Task[]; ext: ExtCard[]; targetHours: number; projectName: (pid: number) => string }) {
  const s = person(ctx, staffId); const r = rate(s);
  const byProject = new Map<string, { cost: number; hrs: number }>();
  mine.forEach((t) => { const k = projectName(t.pid) || 'Project'; const e = byProject.get(k) ?? { cost: 0, hrs: 0 }; e.cost += planCost(ctx, plan, t); e.hrs += planHours(plan, t); byProject.set(k, e); });
  const extHrs = ext.reduce((a, x) => a + (x.hours || 0), 0);
  if (extHrs > 0) byProject.set('Only in Taskmandu', { cost: extHrs * r, hrs: extHrs });
  const rows = [...byProject.entries()].sort((a, b) => b[1].cost - a[1].cost);
  const weekCost = rows.reduce((a, [, v]) => a + v.cost, 0);
  const weekBudget = targetHours * r; const pct = weekBudget ? Math.round((weekCost / weekBudget) * 100) : 0; const left = weekBudget - weekCost;
  if (staffId === '' || !s.name || s.name === 'Unassigned') return null;
  return <div className="mt-2 rounded-xl border border-slate-100 p-2">
    <div className="flex flex-wrap gap-2">
      <Chip label="Cost this week" value={money(weekCost)} hint="Hours planned this week × hourly cost" />
      {weekBudget > 0 && <><Chip label="Week budget" value={money(weekBudget)} hint={`${hr(targetHours)} available × ${money(r)} per hour`} />
        <Chip label={left < 0 ? 'Over' : 'Free'} value={money(Math.abs(left))} tone={left < 0 ? 'text-amber-700' : 'text-emerald-700'} /></>}
      <Chip label="Hourly cost" value={r > 0 ? money(r) : 'Not set'} hint={s.monthly ? `Monthly cost ${money(s.monthly)}` : undefined} />
    </div>
    {weekBudget > 0 && <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2" style={{ width: `${Math.min(100, pct)}%`, background: bar(pct) }} /></div>}
    {rows.length > 0 && weekCost > 0 && <ul className="mt-2 space-y-0.5 text-xs text-slate-600">{rows.map(([name, v]) => <li key={name} className="flex justify-between gap-3"><span className="truncate">{name}</span><span className="tabular-nums">{money(v.cost)} · {hr(v.hrs)} · {Math.round((v.cost / weekCost) * 100)}%</span></li>)}</ul>}
    {r <= 0 && <p className="mt-1 text-xs text-amber-700">No cost rate yet, so their hours show NPR 0. Set monthly cost in Staff rates.</p>}
  </div>;
}
