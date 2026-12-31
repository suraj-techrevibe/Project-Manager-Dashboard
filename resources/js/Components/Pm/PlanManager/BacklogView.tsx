import { useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { shown } from '../../../lib/pmPlan';
import { addToPlan, setState } from './actions';
import { Card, Warn, inputCls, muted, type Props } from './shared';
import TaskEditor, { AddTask } from './TaskEditor';
import MasterDetail from './MasterDetail';
import { dn, hours, hr } from '../../../lib/pmPlan';

export default function BacklogView({ api, ctx, go }: Props) {
  const { doc } = ctx; const [hidden, setHidden] = useState(false); const [drafts, setDrafts] = useState<number[]>([]); const onDraft = (id: number, open: boolean) => setDrafts((l) => (open ? [...l, id] : l.filter((x) => x !== id))); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null); const [open, setOpen] = useState<number | null>(null);
  const send = async (ids: number[], update: boolean) => {
    setBusy(true); setMsg(null);
    try { const r = await api.send(ids, update); const bad = r.filter((x) => !x.ok); const ok = r.length - bad.length; const kept = r.flatMap((x) => x.kept ?? []); setMsg(`${ok} task${ok === 1 ? '' : 's'} ${update ? 'updated' : 'sent'} to Taskmandu${bad.length ? `. ${bad.length} not sent: ${bad.map((b) => b.error).filter(Boolean).slice(0, 3).join(' ')}` : '.'}${kept.length ? ` Kept in Taskmandu because they are completed or have comments: ${kept.join(', ')}.` : ''}`); }
    catch (e: any) { setMsg(e?.response?.data?.message || e?.message || 'Could not reach Taskmandu.'); } finally { setBusy(false); }
  };
  const bl = doc.tasks.filter((t) => shown(ctx, t) === 'backlog' || (hidden && t.st === 'cancelled'));
  const detail = (key: string) => { const pr = doc.projects.find((p) => String(p.id) === key)!; const ts = bl.filter((t) => t.pid === pr.id);
    return <Card><h3 className="break-words text-base font-semibold text-slate-900">{pr.name} <span className={`${muted} font-normal`}>· {ts.length} in backlog</span></h3>
      <div className="mt-2"><AddTask api={api} ctx={ctx} pid={pr.id} onDraft={onDraft} /></div>
      <div className="mt-2">{ts.filter((t) => !drafts.includes(t.id)).map((t) => t.st === 'cancelled'
        ? <div key={t.id} className="flex items-center justify-between gap-2 border-t border-slate-100 py-2.5 text-sm"><span className="min-w-0 break-words text-slate-500 line-through">{t.title || 'Untitled'}</span><button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'todo')}>Restore</button></div>
        : <div key={t.id} className="border-t border-slate-100 py-2.5">
          <button type="button" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)} className="block w-full break-words text-left text-sm font-medium text-slate-900 hover:text-indigo-700">{t.title || 'Untitled'}</button>
          <p className={muted}>{ctx.people.find((s) => s.id === t.who)?.name ?? 'Unassigned'} · {dn(t.due)} · {hr(hours(t))}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2"><select aria-label="Add to plan" className={`${inputCls} min-w-0 flex-1 sm:flex-none`} value="" onChange={(e) => e.target.value && addToPlan(api, t.id, +e.target.value)}><option value="">Add to plan…</option>{doc.plans.filter((p) => p.status !== 'closed').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button type="button" className={btnSecondary} onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Close' : 'Edit'}</button>
            <button type="button" className={btnSecondary} onClick={() => setState(api, t.id, 'cancelled')}>Cancel task</button></div>
          {open === t.id && <TaskEditor api={api} ctx={ctx} task={t} send={send} busy={busy} />}
        </div>)}
        {!ts.length && <p className={muted}>Nothing in the backlog.</p>}</div></Card>; };
  return <div className="space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Weekly backlog</h2><p className={`${muted} hidden sm:block`}>Every task not in an open plan, across all businesses. Cancel what the boss drops, and delete only tasks that were never in a plan or in Taskmandu.</p></div>
      <label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Show cancelled ({doc.tasks.filter((t) => t.st === 'cancelled').length})</label></div>
    {msg && <Warn tone="i">{msg}</Warn>}
    {doc.projects.length ? <MasterDetail heading="Projects" noun="projects" value={picked} onChange={setPicked} detail={detail}
      entries={doc.projects.map((pr) => { const n = bl.filter((t) => t.pid === pr.id).length; return { key: String(pr.id), title: pr.name, meta: `${n} in backlog` }; })} />
      : <Card><p className="text-sm text-slate-500">No projects yet.</p></Card>}
  </div>;
}
