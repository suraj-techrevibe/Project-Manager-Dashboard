import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { PRIORITIES, dn, hr, sameName, type Ctx, type ExtCard, type Task } from '../../../lib/pmPlan';
import type { PlanApi } from './usePlanManager';
import { muted } from './shared';

const first = (c: ExtCard) => (c.assignee ?? '').split(',').map((x) => x.trim()).filter(Boolean)[0] ?? '';

/** A plan task linked to an existing Taskmandu task (never created again there). */
export function importedTask(ctx: Ctx, d: { nid: number }, pid: number, x: ExtCard): Task {
  const who = ctx.people.find((s) => sameName(s.name, first(x)))?.id ?? '';
  return { id: d.nid++, pid, title: x.title, desc: '', who, due: x.due ?? '', pri: PRIORITIES.includes(x.priority as never) ? (x.priority as string) : 'Medium', st: 'todo', doneOn: '', imported: true, tmid: x.task_id, sent_at: new Date().toISOString(),
    subs: [{ id: d.nid++, phase: 'Build', title: x.title, hrs: x.hours || 0, act: '' }] };
}

/**
 * Pulls tasks that already exist and are open in Taskmandu for this business into the Plan manager.
 * They are linked to the real task (never created again), so their hours and cost count in the plan.
 */
export default function ImportExisting({ api, ctx, pid, planId }: { api: PlanApi; ctx: Ctx; pid: number; planId?: number }) {
  const pr = ctx.doc.projects.find((p) => p.id === pid);
  const [open, setOpen] = useState(false); const [pick, setPick] = useState<Set<string>>(new Set());
  if (!pr?.taskmandu_project_id) return null;
  const linked = new Set(ctx.doc.tasks.map((t) => t.tmid).filter(Boolean).map(String));
  const list = ctx.ext.filter((x) => x.project_id === pr.taskmandu_project_id && !linked.has(x.task_id));
  if (!list.length && !open) return null;
  const toggle = (id: string) => setPick((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = () => {
    const chosen = list.filter((x) => pick.has(x.task_id));
    api.update((d) => {
      chosen.forEach((x) => {
        const who = ctx.people.find((s) => sameName(s.name, first(x)))?.id ?? '';
        const t = importedTask(ctx, d, pid, x);
        d.tasks.push(t);
        const plan = planId ? d.plans.find((p) => p.id === planId) : null; if (plan) plan.tids.push(t.id);
      });
    });
    setPick(new Set()); setOpen(false);
  };
  return <span className="relative inline-block">
    <button type="button" className={`${btnSecondary} !py-1 text-xs`} onClick={() => setOpen(!open)}>Add from Taskmandu ({list.length})</button>
    {open && <div className="absolute left-0 z-20 mt-1 w-[34rem] max-w-[90vw] rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg">
      <p className={`${muted} mb-2`}>Open tasks of {pr.name} already in Taskmandu. They are linked, not created again{planId ? ' and added to this plan' : ''}. Tasks with no estimate bring 0 hours, so add hours after.</p>
      <div className="max-h-64 overflow-y-auto">{list.map((x) => <label key={x.task_id} className="flex items-start gap-2 border-t border-slate-100 py-1.5"><input type="checkbox" className="mt-1" checked={pick.has(x.task_id)} onChange={() => toggle(x.task_id)} />
        <span><b>{x.title}</b><span className={muted}> · {first(x) || 'Unassigned'} · {x.hours ? hr(x.hours) : 'no estimate'} · {x.due ? `due ${dn(x.due)}` : 'no due date'} · {x.status}</span></span></label>)}
        {!list.length && <p className={muted}>Nothing new to import.</p>}</div>
      <div className="mt-2 flex gap-2"><button type="button" className={`${btnPrimary} !py-1 text-xs`} disabled={!pick.size} onClick={run}>Import {pick.size || ''}</button>
        <button type="button" className={`${btnSecondary} !py-1 text-xs`} onClick={() => setPick(new Set(list.map((x) => x.task_id)))}>Select all</button></div></div>}
  </span>;
}
