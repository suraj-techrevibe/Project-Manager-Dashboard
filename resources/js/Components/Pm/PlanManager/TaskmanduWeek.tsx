import { useMemo, useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import MultiSelect from '../ui/MultiSelect';
import { dn, hours, hr, type Ctx, type ExtCard, type Plan } from '../../../lib/pmPlan';
import { importedTask } from './ImportExisting';
import { editPlan } from './planOps';
import { Card, inputCls, muted } from './shared';
import type { PlanApi } from './usePlanManager';

type Scope = 'week' | 'overdue' | 'nodate' | 'all';
const SCOPES: [Scope, string][] = [['week', 'Due this week'], ['overdue', 'Overdue'], ['nodate', 'No due date'], ['all', 'All open']];
const first = (c: ExtCard) => (c.assignee ?? '').split(',').map((x) => x.trim()).filter(Boolean)[0] ?? 'Unassigned';

/** What is open in Taskmandu around this week but not in this plan, with filters, so you can see the whole picture and pull work in. */
export default function TaskmanduWeek({ api, ctx, plan }: { api: PlanApi; ctx: Ctx; plan: Plan }) {
  const [open, setOpen] = useState(true); const [scope, setScope] = useState<Scope>('week');
  const [fp, setFp] = useState<string[]>([]); const [fw, setFw] = useState<string[]>([]); const [fs, setFs] = useState<string[]>([]);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const locked = plan.status === 'closed';
  const inPlan = useMemo(() => new Set(ctx.doc.tasks.filter((t) => plan.tids.includes(t.id) && t.tmid).map((t) => String(t.tmid))), [ctx.doc.tasks, plan.tids]);
  const matchedIds = useMemo(() => new Set(Object.values(ctx.matches ?? {}).map((m) => m.task_id)), [ctx.matches]);
  const projName = (x: ExtCard) => ctx.doc.projects.find((p) => p.taskmandu_project_id === x.project_id)?.name ?? api.projects.find((p) => p._id === x.project_id)?.name ?? x.project_name ?? 'No project';
  const base = ctx.ext.filter((x) => !inPlan.has(x.task_id) && !matchedIds.has(x.task_id));
  const inScope = (x: ExtCard) => scope === 'all' ? true : scope === 'nodate' ? !x.due : scope === 'overdue' ? !!x.due && x.due < plan.start : !!x.due && x.due >= plan.start && x.due <= plan.end;
  const scoped = base.filter(inScope);
  const rows = scoped.filter((x) => (!fp.length || fp.includes(projName(x))) && (!fw.length || fw.includes(first(x))) && (!fs.length || fs.includes(x.status ?? '')));
  const opts = (f: (x: ExtCard) => string) => Array.from(new Set(scoped.map(f).filter(Boolean))).sort();
  const toggle = (id: string) => setPick((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const add = (cards: ExtCard[]) => {
    if (!cards.length || locked) return; const hrs: Record<number, number> = {}; const ids: number[] = [];
    api.update((d) => {
      cards.forEach((x) => {
        let local = d.tasks.find((t) => t.tmid === x.task_id);
        if (!local) {
          let pr = d.projects.find((p) => p.taskmandu_project_id === x.project_id);
          if (!pr) { const tm = api.projects.find((p) => p._id === x.project_id); if (!tm) return; pr = { id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }; d.projects.push(pr); }
          local = importedTask(ctx, d, pr.id, x); local.tmid = x.task_id; local.sent_at = new Date().toISOString(); d.tasks.push(local);
        }
        ids.push(local.id); hrs[local.id] = local.subs.reduce((a, s) => a + (s.hrs || 0), 0) || hours(local) || 0;
      });
    });
    if (ids.length) editPlan(api, plan.id, (x) => { x.allocations ??= {}; ids.forEach((id) => { if (!x.tids.includes(id)) x.tids.push(id); x.allocations![String(id)] ??= hrs[id] ?? 0; }); });
    setPick(new Set());
  };
  const chosen = rows.filter((x) => pick.has(x.task_id));
  const byProject = rows.reduce<Record<string, ExtCard[]>>((m, x) => { (m[projName(x)] ??= []).push(x); return m; }, {});

  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span aria-hidden className={`inline-block text-xs text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
        <b className="text-sm">In Taskmandu, not in this plan</b><span className={muted}>{scoped.length} {scope === 'week' ? 'due this week' : scope === 'all' ? 'open' : SCOPES.find((s) => s[0] === scope)![1].toLowerCase()}</span></button>
      {open && <button type="button" className={`${btnSecondary} !py-1 text-xs`} onClick={() => void api.reload()}>Refresh from Taskmandu</button>}
    </div>
    {open && <>
      <p className={`${muted} mt-1`}>Open tasks already in Taskmandu for {dn(plan.start)} – {dn(plan.end)}. Adding one links it (never creates it again) and counts its hours in the team load.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select aria-label="Which tasks" className={inputCls} value={scope} onChange={(e) => setScope(e.target.value as Scope)}>{SCOPES.map(([k, l]) => <option key={k} value={k}>{l} ({base.filter((x) => k === 'all' ? true : k === 'nodate' ? !x.due : k === 'overdue' ? !!x.due && x.due < plan.start : !!x.due && x.due >= plan.start && x.due <= plan.end).length})</option>)}</select>
        <div className="w-44"><MultiSelect label="Projects" allLabel="All projects" options={opts(projName)} value={fp} onChange={setFp} className={inputCls} /></div>
        <div className="w-40"><MultiSelect label="People" allLabel="Everyone" options={opts(first)} value={fw} onChange={setFw} className={inputCls} /></div>
        <div className="w-40"><MultiSelect label="Statuses" allLabel="All statuses" options={opts((x) => x.status ?? '')} value={fs} onChange={setFs} className={inputCls} /></div>
        {(fp.length > 0 || fw.length > 0 || fs.length > 0) && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => { setFp([]); setFw([]); setFs([]); }}>Clear filters</button>}
        <span className="ml-auto flex gap-2"><button type="button" className={btnSecondary} disabled={!rows.length || locked} onClick={() => setPick(pick.size === rows.length ? new Set() : new Set(rows.map((x) => x.task_id)))}>{pick.size === rows.length && rows.length ? 'Clear selection' : 'Select all'}</button>
          <button type="button" className={btnPrimary} disabled={!chosen.length || locked} onClick={() => add(chosen)}>Add {chosen.length || ''} to this week</button></span>
      </div>
      <div className="mt-2 max-h-96 overflow-y-auto">
        {Object.entries(byProject).map(([name, list]) => <div key={name}>
          <p className="sticky top-0 bg-white py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{name} <span className="font-normal normal-case">· {list.length} · {hr(list.reduce((a, x) => a + (x.hours || 0), 0))}</span></p>
          {list.map((x) => <div key={x.task_id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1.5 text-sm">
            <input type="checkbox" aria-label={`Select ${x.title}`} checked={pick.has(x.task_id)} onChange={() => toggle(x.task_id)} disabled={locked} />
            <span className="min-w-0 flex-1 truncate">{x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="font-medium text-slate-900 hover:text-indigo-700">{x.title}</a> : <b>{x.title}</b>}</span>
            <span className={muted}>{first(x)} · {x.hours ? hr(x.hours) : 'no estimate'} · {x.due ? dn(x.due) : 'no date'}</span>
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">{x.status ?? 'Open'}</span>
            <button type="button" className="text-xs text-indigo-700 underline" disabled={locked} onClick={() => add([x])}>Add</button></div>)}</div>)}
        {!rows.length && <p className="py-3 text-sm text-slate-500">{scoped.length ? 'Nothing matches these filters.' : 'Everything open in Taskmandu for this scope is already in the plan.'}</p>}
      </div>
    </>}
  </Card>;
}
