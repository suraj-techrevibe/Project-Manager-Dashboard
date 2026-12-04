import { useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { shown } from '../../../lib/pmPlan';
import { addToPlan, newTask, setState } from './actions';
import { Card, Warn, inputCls, muted, type Props } from './shared';
import TaskEditor, { NewTaskModal } from './TaskEditor';

export default function BacklogView({ api, ctx, go }: Props) {
  const { doc } = ctx; const [hidden, setHidden] = useState(false); const [adding, setAdding] = useState<{ id: number; pid: number } | null>(null); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const send = async (ids: number[], update: boolean) => {
    setBusy(true); setMsg(null);
    try { const r = await api.send(ids, update); const bad = r.filter((x) => !x.ok); const ok = r.length - bad.length; setMsg(`${ok} task${ok === 1 ? '' : 's'} ${update ? 'updated' : 'sent'} to Taskmandu${bad.length ? `. ${bad.length} not sent: ${bad.map((b) => b.error).filter(Boolean).slice(0, 3).join(' ')}` : '.'}`); }
    catch (e: any) { setMsg(e?.response?.data?.message || e?.message || 'Could not reach Taskmandu.'); } finally { setBusy(false); }
  };
  const bl = doc.tasks.filter((t) => shown(ctx, t) === 'backlog' || (hidden && t.st === 'cancelled'));
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Weekly backlog</h2><p className={muted}>Every task not in an open plan, across all businesses. Edit here, cancel what the boss drops, and delete only tasks that were never in a plan or in Taskmandu. Every task uses the same form as everywhere else.</p></div>
      <label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Show cancelled ({doc.tasks.filter((t) => t.st === 'cancelled').length})</label></div>
    {msg && <Warn tone="i">{msg}</Warn>}
    {doc.projects.map((pr) => { const ts = bl.filter((t) => t.pid === pr.id);
      return <Card key={pr.id}><div className="flex items-center justify-between"><b className="text-base">{pr.name} <span className={`${muted} font-normal`}>· {ts.length} in backlog</span></b><button type="button" className={btnSecondary} onClick={() => api.update((d) => { const t = newTask(d, pr.id); d.tasks.push(t); setAdding({ id: t.id, pid: pr.id }); })}>+ Add task</button></div>
        {ts.filter((t) => t.id !== adding?.id).map((t) => t.st === 'cancelled'
          ? <div key={t.id} className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 p-3"><span className="text-slate-500 line-through">{t.title || 'Untitled'}</span><button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'todo')}>Restore</button></div>
          : <div key={t.id} className="mt-3"><div className="flex flex-wrap items-center gap-2"><select aria-label="Add to plan" className={inputCls} value="" onChange={(e) => e.target.value && addToPlan(api, t.id, +e.target.value)}><option value="">Add to plan…</option>{doc.plans.filter((p) => p.status !== 'closed').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'cancelled')}>Cancel task</button></div>
              <TaskEditor api={api} ctx={ctx} task={t} send={send} busy={busy} /></div>)}
        {!ts.length && <p className={`${muted} mt-2`}>Nothing in the backlog.</p>}</Card>; })}
    <NewTaskModal api={api} ctx={ctx} pid={adding?.pid ?? 0} projectName={doc.projects.find((p) => p.id === adding?.pid)?.name ?? ''} id={adding?.id ?? null} onClose={() => setAdding(null)} send={send} busy={busy} />
    {!doc.projects.length && <Card><p className="text-sm text-slate-500">No projects yet.</p></Card>}
  </div>;
}
