import { useState } from 'react';
import { hr, money, person, rate, weeklyOf, type Ctx, type Plan } from '../../../lib/pmPlan';
import { budgetOf, isClient, monthLines, monthName, pct, projectTotal, tone, total, unrated, weekLines } from '../../../lib/pmMoney';
import { NumField, muted } from './shared';
import type { PlanApi } from './usePlanManager';

const Bar = ({ p }: { p: number }) => <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${p}% of budget used`}><div className="h-1.5" style={{ width: `${Math.min(100, p)}%`, background: tone(p) }} /></div>;
const Cell = ({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) => <div className="min-w-[8rem]"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p><p className={`text-sm font-semibold tabular-nums ${warn ? 'text-red-700' : 'text-slate-900'}`}>{value}</p>{note && <p className={muted}>{note}</p>}</div>;

/** Labour cost against budget for one project. An ongoing business is held to a monthly budget; a client job to its one fixed budget. */
/** A closed money box: one line that says where the budget stands, and opens for the detail. */
const Fold = ({ title, note, warn, onOpen }: { title: string; note: string; warn?: boolean; onOpen: () => void }) => <button type="button" aria-expanded={false} onClick={onOpen} className="mt-2 flex w-full flex-wrap items-center gap-x-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50">
  <span className="font-semibold text-slate-900"><span className="mr-1.5 text-slate-400">▸</span>{title}</span><span className={`text-xs ${warn ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{note}</span></button>;
const Unfold = ({ title, onClose }: { title: string; onClose: () => void }) => <button type="button" aria-expanded onClick={onClose} className="mb-1 text-sm font-semibold text-slate-900"><span className="mr-1.5 text-slate-400">▾</span>{title}</button>;

export function ProjectMoney({ api, ctx, pid, plan, ym, collapsible }: { api: PlanApi; ctx: Ctx; pid: number; plan?: Plan; ym: string; collapsible?: boolean }) {
  const [more, setMore] = useState(false); const [editing, setEditing] = useState(false); const [shown, setShown] = useState(false);
  const pr = ctx.doc.projects.find((x) => x.id === pid); if (!pr) return null;
  const client = isClient(pr); const budget = budgetOf(pr);
  const wk = plan ? weekLines(ctx, plan).filter((l) => l.pid === pid) : []; const mo = monthLines(ctx, ym).filter((l) => l.pid === pid);
  const week = total(wk); const month = total(mo); const whole = projectTotal(ctx, pid);
  const used = client ? whole.cost : month.cost; const p = pct(used, budget);
  const missing = unrated(ctx, [...wk, ...mo]);
  const setBudget = (n: number) => api.update((d) => { const x = d.projects.find((y) => y.id === pid); if (x) { if (client) x.budget = n; else x.monthly_budget = n; } });
  const people = [...new Set([...wk, ...mo].map((l) => l.who))].map((id) => ({ id, name: person(ctx, id).name, w: total(wk, (l) => l.who === id), m: total(mo, (l) => l.who === id) })).sort((a, b) => b.m.cost - a.m.cost);
  const label = client ? 'Whole project' : monthName(ym);
  if (collapsible && !shown) return <Fold title="Budget" warn={budget > 0 && p > 100} onOpen={() => setShown(true)} note={`${plan ? `${money(week.cost)} this week · ` : ''}${budget > 0 ? `${money(budget - used)} ${budget - used >= 0 ? 'left' : 'over'} (${p}% used)` : 'no budget yet'}${missing.length ? ' · missing cost rates' : ''}`} />;
  return <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
    {collapsible && <Unfold title="Budget" onClose={() => setShown(false)} />}
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
      {plan && <Cell label="This week" value={money(week.cost)} note={hr(week.hours)} />}
      <Cell label={client ? 'Planned, whole project' : `${label} so far`} value={money(used)} note={client ? hr(whole.hours) : hr(month.hours)} />
      <div className="min-w-[12rem] flex-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{client ? 'Project budget' : 'Monthly budget'}</p>
        {budget > 0 && !editing ? <><p className={`text-sm font-semibold tabular-nums ${p > 100 ? 'text-red-700' : 'text-slate-900'}`}>{money(budget - used)} {budget - used >= 0 ? 'left' : 'over'} <span className="font-normal text-slate-500">· {p}% of {money(budget)}</span> <button type="button" className="ml-1 text-xs font-normal text-indigo-700 underline" onClick={() => setEditing(true)}>Change</button></p><Bar p={p} /></>
          : <label className="flex items-center gap-2 text-xs text-slate-600">{budget > 0 ? 'NPR' : `No ${client ? '' : 'monthly '}budget yet. NPR`}<NumField aria-label={client ? 'Project budget' : 'Monthly budget'} className="w-32 !py-1" value={budget} onCommit={(n) => { setBudget(n); setEditing(false); }} /></label>}
      </div>
      {people.length > 0 && <button type="button" className="text-xs text-indigo-700 underline" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide who' : 'Who costs what'}</button>}
    </div>
    {!client && <p className={`${muted} mt-1`}>Ongoing business: the budget is per month and starts again each month, so new weekly tasks don't use up one growing total. All its tasks together, backlog included, come to {money(whole.cost)}.</p>}
    {missing.length > 0 && <p className="mt-1 text-xs text-amber-700">No cost rate for {missing.join(', ')}, so their hours show NPR 0. Set it in Staff rates.</p>}
    {more && <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Person</th>{plan && <th className="py-1 text-right font-medium">This week</th>}<th className="py-1 text-right font-medium">{monthName(ym)}</th></tr></thead>
      <tbody>{people.map((x) => <tr key={x.id || 'none'} className="border-t border-slate-100"><td className="py-1">{x.name}</td>{plan && <td className="py-1 text-right tabular-nums">{hr(x.w.hours)} · {money(x.w.cost)}</td>}<td className="py-1 text-right tabular-nums">{hr(x.m.hours)} · {money(x.m.cost)}</td></tr>)}</tbody></table>}
  </div>;
}

/** What one team member costs this week and this month: against their weekly capacity and their monthly pay, split by project. */
export function PersonMoney({ ctx, staffId, plan, ym, targetHours, collapsible }: { ctx: Ctx; staffId: string; plan: Plan; ym: string; targetHours?: number; collapsible?: boolean }) {
  const [shown, setShown] = useState(false);
  const s = ctx.people.find((x) => x.id === staffId); if (!s) return null;
  const r = rate(s); const wk = weekLines(ctx, plan).filter((l) => l.who === staffId); const mo = monthLines(ctx, ym).filter((l) => l.who === staffId);
  const week = total(wk); const month = total(mo); const cap = (targetHours ?? weeklyOf(s)) * r; const pw = pct(week.cost, cap); const pm = pct(month.cost, s.monthly);
  const byProject = [...new Set(wk.map((l) => l.pid))].map((pid) => ({ name: ctx.doc.projects.find((x) => x.id === pid)?.name ?? 'Project', ...total(wk, (l) => l.pid === pid) })).sort((a, b) => b.cost - a.cost);
  if (!(r > 0)) return <p className="mt-2 text-xs text-amber-700">No cost rate for {s.name}, so cost shows NPR 0. Set monthly cost in Staff rates.</p>;
  if (collapsible && !shown) return <Fold title="Cost" warn={pw > 100 || pm > 100} onOpen={() => setShown(true)} note={`${money(week.cost)} this week · ${pm}% of monthly cost planned`} />;
  return <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
    {collapsible && <Unfold title="Cost" onClose={() => setShown(false)} />}
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
      <div className="min-w-[12rem] flex-1"><Cell label="This week" value={money(week.cost)} note={`${hr(week.hours)} of ${money(cap)} capacity (${hr(targetHours ?? weeklyOf(s))})`} /><Bar p={pw} /></div>
      <div className="min-w-[12rem] flex-1"><Cell label={`${monthName(ym)} planned`} value={money(month.cost)} note={`${pm}% of ${money(s.monthly)} monthly cost · ${hr(month.hours)}`} /><Bar p={pm} /></div>
    </div>
    {byProject.length > 0 && <p className={`${muted} mt-1`}>This week by project: {byProject.map((b) => `${b.name} ${money(b.cost)} (${hr(b.hours)})`).join(' · ')}</p>}
  </div>;
}
