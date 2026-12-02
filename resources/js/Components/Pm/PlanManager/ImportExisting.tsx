import { useEffect, useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { PRIORITIES, dn, hr, sameName, type Ctx, type ExtCard, type Task } from '../../../lib/pmPlan';
import type { PlanApi } from './usePlanManager';
import { muted } from './shared';

const first = (c: ExtCard) => (c.assignee ?? '').split(',').map((x) => x.trim()).filter(Boolean)[0] ?? '';

/**
 * Pulls tasks that already exist and are open in Taskmandu for this business into the Plan manager.
 * They are linked to the real task (never created again), so their hours and cost count in the plan.
 */
export default function ImportExisting({ api, ctx, pid, planId }: { api: PlanApi; ctx: Ctx; pid: number; planId?: number }) {
  const pr = ctx.doc.projects.find((p) => p.id === pid);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!pr?.taskmandu_project_id) return null;
  const linked = new Set(ctx.doc.tasks.map((t) => t.tmid).filter(Boolean).map(String));
  const list = ctx.ext.filter((x) => x.project_id === pr.taskmandu_project_id && !linked.has(x.task_id));
  if (!list.length && !open) return null;

  const close = () => {
    setOpen(false);
    setPick(new Set());
  };
  const toggle = (id: string) => setPick((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const run = () => {
    const chosen = list.filter((x) => pick.has(x.task_id));
    api.update((d) => {
      chosen.forEach((x) => {
        const who = ctx.people.find((s) => sameName(s.name, first(x)))?.id ?? '';
        const t: Task = {
          id: d.nid++, pid, title: x.title, desc: '', who, due: x.due ?? '',
          pri: PRIORITIES.includes(x.priority as never) ? (x.priority as string) : 'Medium',
          st: 'todo', doneOn: '', imported: true, tmid: x.task_id, sent_at: new Date().toISOString(),
          subs: [{ id: d.nid++, phase: 'Build', title: x.title, hrs: x.hours || 0, act: '' }],
        };
        d.tasks.push(t);
        const plan = planId ? d.plans.find((p) => p.id === planId) : null;
        if (plan) plan.tids.push(t.id);
      });
    });
    close();
  };

  return <span className="inline-block">
    <button type="button" className={`${btnSecondary} !py-1 text-xs`} onClick={() => setOpen(true)}>
      Add from Taskmandu ({list.length})
    </button>
    {open && <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={`taskmandu-import-title-${pid}-${planId ?? 'project'}`}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id={`taskmandu-import-title-${pid}-${planId ?? 'project'}`} className="text-base font-semibold text-slate-900">
              Add existing Taskmandu tasks
            </h2>
            <p className={`${muted} mt-1`}>{pr.name} · {list.length} available task{list.length === 1 ? '' : 's'}</p>
          </div>
          <button type="button" aria-label="Close Taskmandu task picker" className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900" onClick={close}>×</button>
        </header>

        <div className="px-5 py-3">
          <p className={muted}>
            Choose tasks that already exist in Taskmandu. They will be linked here, not duplicated
            {planId ? ' and added to this plan' : ''}. Imported hours are the current Taskmandu estimates; review them before approving the plan.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          {list.map((x) => <label key={x.task_id} className="flex cursor-pointer items-start gap-3 border-t border-slate-100 py-3">
            <input type="checkbox" className="mt-1 size-4 shrink-0" checked={pick.has(x.task_id)} onChange={() => toggle(x.task_id)} />
            <span className="min-w-0">
              <b className="block text-slate-900">{x.title}</b>
              <span className={muted}>
                {first(x) || 'Unassigned'} · {x.hours ? hr(x.hours) : 'No estimate'} · {x.due ? `Due ${dn(x.due)}` : 'No due date'} · {x.status || 'Unknown status'}
              </span>
            </span>
          </label>)}
          {!list.length && <p className="py-8 text-center text-slate-500">There are no new open tasks to import for this project.</p>}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            className={`${btnSecondary} !py-1.5 text-xs`}
            onClick={() => setPick(pick.size === list.length ? new Set() : new Set(list.map((x) => x.task_id)))}
            disabled={!list.length}
          >
            {pick.size === list.length && list.length ? 'Clear selection' : 'Select all'}
          </button>
          <div className="flex items-center gap-2">
            <span className={muted}>{pick.size} selected</span>
            <button type="button" className={btnSecondary} onClick={close}>Cancel</button>
            <button type="button" className={btnPrimary} disabled={!pick.size} onClick={run}>
              Import {pick.size || ''}
            </button>
          </div>
        </footer>
      </section>
    </div>}
  </span>;
}
