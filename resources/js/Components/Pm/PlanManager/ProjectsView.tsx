import ImportExisting from './ImportExisting';
import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { cost, dn, hours, hr, money, shown, state, type Project } from '../../../lib/pmPlan';
import { addToPlan, newTask, toBacklog } from './actions';
import { Card, ConfirmButton, H2, NumField, SentPill, StatePill, Warn, inputCls, lbl, muted, type Props } from './shared';
import TaskEditor from './TaskEditor';

const SHOWN_FILTERS = [['nb', 'Backlog', 'backlog'], ['fa', 'Archived', 'archived'], ['fc', 'Cancelled', 'cancelled']] as const;

export function useFilters() {
  const [f, setF] = useState({ nb: true, fa: false, fc: false });
  return { f, setF };
}

export function ProjectsView({ api, ctx, go }: Props) {
  const { doc } = ctx; const { f, setF } = useFilters(); const [pick, setPick] = useState('');
  const free = api.projects.filter((p) => !doc.projects.some((x) => x.taskmandu_project_id === p._id));
  const add = () => { const tm = api.projects.find((p) => p._id === pick); if (!tm) return;
    const id = doc.nid; api.update((d) => { d.projects.push({ id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }); }); setPick(''); go({ v: 'pedit', id }); };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Backlog tasks</h2><p className={muted}>Step 1: each business is a Taskmandu project with its full list of tasks, including backlog. Step 2: pick tasks from here into a Weekly plan. Open the proposal to show your boss.</p></div>
      <div className="flex flex-wrap items-center gap-3">{SHOWN_FILTERS.map(([k, l, st]) => <label key={k} className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l} ({doc.tasks.filter((t) => shown(ctx, t) === st).length})</label>)}</div></div>
    <Card><div className="flex flex-wrap items-end gap-2"><label className={lbl}>Add a business from Taskmandu<select className={`${inputCls} mt-1 block w-72`} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a Taskmandu project…</option>{free.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></label>
      <button type="button" className={btnPrimary} disabled={!pick} onClick={add}>Add project</button>{!api.projects.length && <span className="text-xs text-amber-700">Taskmandu projects did not load. Reload the page to try again.</span>}</div></Card>
    {doc.projects.map((pr) => {
      const all = doc.tasks.filter((t) => t.pid === pr.id), live = all.filter((t) => state(ctx, t) !== 'cancelled');
      const ts = all.filter((t) => { const k = shown(ctx, t); return k === 'backlog' ? f.nb : k === 'archived' ? f.fa : k === 'cancelled' ? f.fc : true; });
      const h = live.reduce((a, t) => a + hours(t), 0), c = live.reduce((a, t) => a + cost(ctx, t), 0), u = pr.budget ? Math.round(c / pr.budget * 100) : 0;
      return <Card key={pr.id}><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="text-base">{pr.name}</b> <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">{pr.kind ?? 'internal'}</span>{pr.client_name && <span className="text-xs text-slate-500">· {pr.client_name}</span>}
        <p className={muted}>{pr.estimate_hours ? `Whole project estimate ${hr(pr.estimate_hours)} · ` : ''}{live.length} tasks · {hr(h)} task estimate · {money(c)}{pr.budget ? ` · ${u}% of ${money(pr.budget)} budget` : ''}</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" className={btnPrimary} onClick={() => go({ v: 'proposal', id: pr.id })}>Proposal</button><button type="button" className={btnSecondary} onClick={() => go({ v: 'pedit', id: pr.id })}>Edit</button>
          <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { const ids = d.tasks.filter((t) => t.pid === pr.id).map((t) => t.id); d.tasks = d.tasks.filter((t) => t.pid !== pr.id); d.plans.forEach((p) => { p.tids = p.tids.filter((x) => !ids.includes(x)); p.base = p.base.filter((x) => !ids.includes(x)); }); d.projects = d.projects.filter((p) => p.id !== pr.id); })} /></div></div>
        <div className="mt-2 overflow-x-auto">{ts.map((t) => { const k = shown(ctx, t); const P = ctx.people.find((p) => p.id === t.who);
          return <div key={t.id} className="grid min-w-[560px] grid-cols-[2fr_1fr_1fr_1fr] items-center gap-2 border-t border-slate-100 py-2 text-sm">
            <span className="flex flex-wrap items-center gap-1.5">{t.title || 'Untitled'} <StatePill ctx={ctx} t={t} /><SentPill ctx={ctx} t={t} />
              {(k === 'planned' || k === 'progress') && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => toBacklog(api, t.id)}>Send to backlog</button>}
              {k === 'backlog' && <select aria-label="Add to plan" className={`${inputCls} !py-1 text-xs`} value="" onChange={(e) => e.target.value && addToPlan(api, t.id, +e.target.value)}><option value="">Add to plan…</option>{doc.plans.filter((p) => p.status !== 'closed').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</span>
            <span>{P?.name ?? 'Unassigned'}</span><span>{dn(t.due)}</span><span>{hr(hours(t))} estimate{t.remaining_hours == null ? '' : ` · ${hr(t.remaining_hours)} remaining`} · {money(cost(ctx, t))}</span></div>; })}</div></Card>;
    })}
    {!doc.projects.length && <Card><p className="text-sm text-slate-500">No projects yet. Add a business from Taskmandu above.</p></Card>}
  </div>;
}

const FIELD = (api: Props['api'], pr: Project, key: keyof Project, label: string, w = 'w-40', ph?: string) =>
  <label className={lbl}>{label}<input className={`${inputCls} mt-1 block ${w}`} placeholder={ph} value={String(pr[key] ?? '')} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) (x as any)[key] = e.target.value; })} /></label>;
const NUM = (api: Props['api'], pr: Project, key: 'budget' | 'rev' | 'exp' | 'days', label: string, w = 'w-36', ph?: string) =>
  <label className={lbl}>{label}<NumField className={`mt-1 block ${w}`} placeholder={ph} value={pr[key]} onCommit={(n) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x[key] = n; })} /></label>;

export function ProjectEdit({ api, ctx, go, id }: Props & { id: number }) {
  const pr = ctx.doc.projects.find((p) => p.id === id); const { f, setF } = useFilters(); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [adding, setAdding] = useState<number | null>(null);
  if (!pr) return <Warn>This project no longer exists.</Warn>;
  const all = ctx.doc.tasks.filter((t) => t.pid === pr.id), live = all.filter((t) => state(ctx, t) !== 'cancelled');
  const ts = all.filter((t) => { const k = shown(ctx, t); return k === 'backlog' ? f.nb : k === 'archived' ? f.fa : k === 'cancelled' ? f.fc : true; });
  const c = live.reduce((a, t) => a + cost(ctx, t), 0), u = pr.budget ? Math.round(c / pr.budget * 100) : 0;
  const send = async (ids: number[], update: boolean) => {
    setBusy(true); setMsg(null);
    try { const r = await api.send(ids, update); const bad = r.filter((x) => !x.ok); const ok = r.length - bad.length;
      setMsg(`${ok} task${ok === 1 ? '' : 's'} ${update ? 'updated' : 'sent'} to Taskmandu${bad.length ? `. ${bad.length} not sent: ${bad.map((b) => b.error).filter(Boolean).slice(0, 3).join(' ')}` : '.'}`); }
    catch (e: any) { setMsg(e?.response?.data?.message || e?.message || 'Could not reach Taskmandu.'); } finally { setBusy(false); }
  };
  const unsent = live.filter((t) => !t.tmid && t.title.trim() && ctx.people.find((p) => p.id === t.who)?.employee_id);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Edit project</h2><p className={muted}>Each task has one person and one due date. All subtasks are done by that person. Changes save automatically.</p></div>
      <button type="button" className={btnSecondary} onClick={() => go({ v: 'projects' })}>‹ Backlog tasks</button></div>
    <Card>
      <div className="flex flex-wrap gap-3"><label className={lbl}>Work type<select className={`${inputCls} mt-1 block`} value={pr.kind ?? 'internal'} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.kind = e.target.value as 'internal' | 'client'; })}><option value="internal">Internal business</option><option value="client">External client</option></select></label>{pr.kind === 'client' && <>{FIELD(api, pr, 'client_name', 'Client name', 'w-52')}<label className={lbl}>Whole-project estimate (hours)<NumField className="mt-1 block w-36" value={pr.estimate_hours ?? 0} onCommit={(n) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.estimate_hours = n; })} /></label></>}{FIELD(api, pr, 'name', 'Project name', 'w-60')}{FIELD(api, pr, 'to', 'Prepared for', 'w-48', 'Management')}{NUM(api, pr, 'budget', 'Budget NPR')}{FIELD(api, pr, 'svc', 'Service', 'w-32', 'Website')}{NUM(api, pr, 'rev', 'Revenue charged NPR', 'w-40', 'blank = quote')}{NUM(api, pr, 'exp', 'Direct expenses NPR')}
        <label className={lbl}>Income month<input type="month" className={`${inputCls} mt-1 block`} value={pr.month} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.month = e.target.value; })} /></label>{NUM(api, pr, 'days', 'Days to finish', 'w-28')}</div>
      {pr.kind === 'client' && <label className={`${lbl} mt-3 block`}>Link to an existing Taskmandu project<select className={`${inputCls} mt-1 block w-full max-w-md`} value={pr.taskmandu_project_id ?? ''} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.taskmandu_project_id = e.target.value || null; })}><option value="">Not linked yet — keep tasks in PM only</option>{api.projects.filter((p) => p._id === pr.taskmandu_project_id || !ctx.doc.projects.some((other) => other.id !== pr.id && other.taskmandu_project_id === p._id)).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select><span className={muted}>Linking allows you to publish approved PM tasks to this Taskmandu project. It does not create or send tasks by itself. If the client project is not listed, create it in Taskmandu first, then reload this page.</span></label>}
      <label className={`${lbl} mt-3`}>Summary for the proposal<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={pr.sum} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.sum = e.target.value; })} /></label>
      <label className={`${lbl} mt-2`}>Assumptions and terms<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={pr.terms} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.terms = e.target.value; })} /></label>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2" style={{ width: `${Math.min(100, u)}%`, background: u > 100 ? '#dc2626' : u > 80 ? '#f59e0b' : '#16a34a' }} /></div>
      <p className={muted}>{money(c)} planned for all tasks{pr.budget ? ` · ${u}% of budget` : ''}</p></Card>
    <div className="flex flex-wrap items-center gap-3"><H2>Tasks ({ts.length})</H2>
      {SHOWN_FILTERS.map(([k, l, st]) => <label key={k} className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l} ({all.filter((t) => shown(ctx, t) === st).length})</label>)}
      <span className="ml-auto flex gap-2"><ImportExisting api={api} ctx={ctx} pid={pr.id} /><button type="button" className={btnSecondary} onClick={() => api.update((d) => { const t = newTask(d, pr.id); d.tasks.push(t); setAdding(t.id); })}>+ Add task</button>
        <button type="button" className={btnPrimary} disabled={busy || !unsent.length || !pr.taskmandu_project_id} onClick={() => send(unsent.map((t) => t.id), false)}>{busy ? 'Sending…' : !pr.taskmandu_project_id ? 'Link Taskmandu project first' : `Send ${unsent.length} to Taskmandu`}</button></span></div>
    {(() => { const bare = [...new Set(live.map((t) => ctx.people.find((p) => p.id === t.who)).filter((p) => p && !p.monthly).map((p) => p!.name))]; return bare.length ? <Warn>No cost rate yet for {bare.join(', ')}, so their tasks show NPR 0. Set monthly cost in Staff rates.</Warn> : null; })()}
    {pr.kind === 'client' && !pr.taskmandu_project_id && <Warn tone="i">This client project is saved in PM only. Link an existing Taskmandu project above before publishing its tasks.</Warn>}
    {msg && <Warn tone="i">{msg}</Warn>}
    {adding !== null && (() => { const nt = ctx.doc.tasks.find((x) => x.id === adding); if (!nt) return null; return <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4"><div className="w-full max-w-4xl rounded-2xl bg-white p-4 shadow-xl"><div className="flex items-center justify-between"><h3 className="text-base font-semibold">New task in {pr.name}</h3><button type="button" className="text-sm text-slate-500" onClick={() => { api.update((d) => { d.tasks = d.tasks.filter((x) => x.id !== adding); }); setAdding(null); }}>Discard</button></div><TaskEditor api={api} ctx={ctx} task={nt} send={send} busy={busy} /><div className="mt-3 flex justify-end"><button type="button" className={btnPrimary} disabled={!nt.title.trim()} onClick={() => setAdding(null)}>{nt.title.trim() ? 'Add task' : 'Give the task a title'}</button></div></div></div>; })()}
    {ts.filter((t) => t.id !== adding).map((t) => <TaskEditor key={t.id} api={api} ctx={ctx} task={t} send={send} busy={busy} />)}
    {!ts.length && <Card><p className="text-sm text-slate-500">No tasks to show. Add a task, or tick Backlog or Archived above.</p></Card>}
  </div>;
}
