import { useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { PRIORITIES, hours, hr, shown } from '../../../lib/pmPlan';
import { addToPlan, findTask, newTask, setState } from './actions';
import { Card, ConfirmButton, SentPill, inputCls, muted, type Props } from './shared';
import { PersonPicker } from './TaskEditor';

export default function BacklogView({ api, ctx, go }: Props) {
  const { doc } = ctx; const [hidden, setHidden] = useState(false);
  const ever = (id: number) => doc.plans.some((p) => p.tids.includes(id) || p.base.includes(id));
  const bl = doc.tasks.filter((t) => shown(ctx, t) === 'backlog' || (hidden && t.st === 'cancelled'));
  const edit = (id: number, fn: (t: NonNullable<ReturnType<typeof findTask>>) => void) => api.update((d) => { const t = findTask(d, id); if (t) fn(t); });
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Backlog</h2><p className={muted}>Every task not in an open plan, across all businesses. Edit here, cancel what the boss drops, and delete only tasks that were never in a plan or in Taskmandu. Hours are edited in the project.</p></div>
      <label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Show cancelled ({doc.tasks.filter((t) => t.st === 'cancelled').length})</label></div>
    {doc.projects.map((pr) => { const ts = bl.filter((t) => t.pid === pr.id);
      return <Card key={pr.id}><div className="flex items-center justify-between"><b className="text-base">{pr.name} <span className={`${muted} font-normal`}>· {ts.length} in backlog</span></b><button type="button" className={btnSecondary} onClick={() => api.update((d) => { d.tasks.push(newTask(d, pr.id)); })}>+ Add task</button></div>
        {ts.map((t) => t.st === 'cancelled'
          ? <div key={t.id} className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 p-3"><span className="text-slate-500 line-through">{t.title || 'Untitled'}</span><button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'todo')}>Restore</button></div>
          : <div key={t.id} className="mt-2 rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-center gap-2">
              <input aria-label="Task title" className={`${inputCls} min-w-[200px] flex-1 font-medium`} value={t.title} disabled={!!t.tmid} onChange={(e) => edit(t.id, (x) => { x.title = e.target.value; })} placeholder="Task title" />
              <PersonPicker api={api} ctx={ctx} value={t.who} onChange={(id) => edit(t.id, (x) => { x.who = id; })} />
              <input type="date" aria-label="Due date" className={inputCls} value={t.due} onChange={(e) => edit(t.id, (x) => { x.due = e.target.value; })} />
              <select aria-label="Priority" className={inputCls} value={t.pri} onChange={(e) => edit(t.id, (x) => { x.pri = e.target.value; })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select><SentPill ctx={ctx} t={t} /><span className={muted}>{hr(hours(t))}</span></div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select aria-label="Add to plan" className={inputCls} value="" onChange={(e) => e.target.value && addToPlan(api, t.id, +e.target.value)}><option value="">Add to plan…</option>{doc.plans.filter((p) => p.status !== 'closed').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button type="button" className={btnSecondary} onClick={() => go({ v: 'pedit', id: pr.id })}>Edit hours in project</button><button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'cancelled')}>Cancel task</button>
              {ever(t.id) || t.tmid ? <span className={muted}>{t.tmid ? 'Already in Taskmandu, so it can only be cancelled here.' : 'Was in a plan, so it can only be cancelled.'}</span> : <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { d.tasks = d.tasks.filter((x) => x.id !== t.id); })} />}</div></div>)}
        {!ts.length && <p className={`${muted} mt-2`}>Nothing in the backlog.</p>}</Card>; })}
    {!doc.projects.length && <Card><p className="text-sm text-slate-500">No projects yet.</p></Card>}
  </div>;
}
