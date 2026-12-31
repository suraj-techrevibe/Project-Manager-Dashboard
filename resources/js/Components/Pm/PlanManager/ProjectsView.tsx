import ImportExisting from './ImportExisting';
import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { cost, dn, hours, hr, money, shown, state, type Project, stage } from '../../../lib/pmPlan';
import { addToPlan, newTask, toBacklog } from './actions';
import { Card, H2, NumField, SentPill, StagePill, StatePill, Warn, inputCls, lbl, muted, type Props, qaMenuItems } from './shared';
import TaskEditor, { AddTask, NewTaskForm, useSend } from './TaskEditor';
import { ProjectMoney } from './Money';
import { budgetOf, isClient, monthLines, monthName, pct, total } from '../../../lib/pmMoney';
import PlanAll from './PlanAll';
import MasterDetail from './MasterDetail';
import Menu from '../Operations/Menu';
import { FilterChips, bucket, bucketChips, passes, useChipSelection } from './TaskFilters';

export function ProjectsView({ api, ctx, go }: Props) {
  const { doc } = ctx; const sel = useChipSelection(); const [filtersOpen, setFiltersOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<number[]>([]); const onDraft = (id: number, open: boolean) => setDrafts((l) => (open ? [...l, id] : l.filter((x) => x !== id)));
  const free = api.projects.filter((p) => !doc.projects.some((x) => x.taskmandu_project_id === p._id));
  const add = (tmId: string) => { const tm = api.projects.find((p) => p._id === tmId); if (!tm) return;
    const id = doc.nid; api.update((d) => { d.projects.push({ id: d.nid++, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }); }); go({ v: 'pedit', id }); };
  const remove = (pr: Project) => {
    if (!window.confirm(`Delete "${pr.name}" and its tasks from the Plan manager?`)) return;
    api.update((d) => { const ids = d.tasks.filter((t) => t.pid === pr.id).map((t) => t.id); d.tasks = d.tasks.filter((t) => t.pid !== pr.id); d.plans.forEach((p) => { p.tids = p.tids.filter((x) => !ids.includes(x)); p.base = p.base.filter((x) => !ids.includes(x)); }); d.projects = d.projects.filter((p) => p.id !== pr.id); });
  };
  const liveOf = (pid: number) => doc.tasks.filter((t) => t.pid === pid && state(ctx, t) !== 'cancelled');

  const detail = (pr: Project) => {
    const live = liveOf(pr.id);
    const ts = doc.tasks.filter((t) => t.pid === pr.id && passes(sel.selected, bucket(ctx, t)) && !drafts.includes(t.id));
    const h = live.reduce((a, t) => a + hours(t), 0), c = live.reduce((a, t) => a + cost(ctx, t), 0), u = pr.budget ? Math.round(c / pr.budget * 100) : 0;
    const money_ = () => { const ym = ctx.today.slice(0, 7); const m = total(monthLines(ctx, ym).filter((l) => l.pid === pr.id)).cost; const b = budgetOf(pr); return `${money(m)} planned in ${monthName(ym)}${b ? ` · ${pct(m, b)}% of ${money(b)} monthly budget` : ' · no monthly budget yet'}`; };
    return <Card>
      <div className="flex items-start justify-between gap-2"><div className="min-w-0">
        <h3 className="break-words text-base font-semibold text-slate-900">{pr.name}</h3>
        <p className={muted}><span className="mr-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">{pr.kind ?? 'internal'}</span>{pr.client_name ? `${pr.client_name} · ` : ''}{pr.estimate_hours ? `Whole project estimate ${hr(pr.estimate_hours)} · ` : ''}{live.length} tasks · {hr(h)} task estimate · {isClient(pr) ? `${money(c)}${pr.budget ? ` · ${u}% of ${money(pr.budget)} budget` : ''}` : money_()}</p></div>
        <Menu label={`More actions for ${pr.name}`} items={[{ label: 'Edit project', onSelect: () => go({ v: 'pedit', id: pr.id }) }, { label: 'Proposal', onSelect: () => go({ v: 'proposal', id: pr.id }) }, { label: 'Delete project', onSelect: () => remove(pr), danger: true }]} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2"><AddTask api={api} ctx={ctx} pid={pr.id} onDraft={onDraft} /><PlanAll api={api} ctx={ctx} pid={pr.id} /></div>
      <div className="mt-2">{ts.map((t) => { const k = shown(ctx, t); const P = ctx.people.find((p) => p.id === t.who);
        return <div key={t.id} className="border-t border-slate-100 py-2.5">
          <div className="flex items-start justify-between gap-2"><p className="min-w-0 break-words text-sm text-slate-900">{t.title || 'Untitled'}</p>
            {stage(ctx, t) === 'review' && <Menu label={`Actions for ${t.title || 'task'}`} items={qaMenuItems(t.tmid || ctx.matches?.[String(t.id)]?.task_id, true)} />}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <StagePill ctx={ctx} t={t} />
            <span className={muted}>{P?.name ?? 'Unassigned'} · {dn(t.due)} · {hr(hours(t))} estimate{t.remaining_hours == null ? '' : ` · ${hr(t.remaining_hours)} remaining`} · {money(cost(ctx, t))}</span>
            <span className="ml-auto">{(k === 'planned' || k === 'progress') && !t.tmid && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => toBacklog(api, t.id)}>Send to backlog</button>}
              {k === 'backlog' && <select aria-label="Add to plan" className={`${inputCls} !py-1 text-xs`} value="" onChange={(e) => e.target.value && addToPlan(api, t.id, +e.target.value)}><option value="">Add to plan…</option>{doc.plans.filter((p) => p.status !== 'closed').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</span>
          </div></div>; })}
        {!ts.length && <p className={muted}>{sel.selected.length ? 'No task matches this filter.' : 'No tasks yet.'}</p>}</div>
    </Card>;
  };

  const footer = <>
    <select aria-label="Add a business from Taskmandu" className={`${inputCls} w-full`} value="" onChange={(e) => e.target.value && add(e.target.value)}><option value="">+ Add a business from Taskmandu…</option>{free.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
    {!api.projects.length && <p className="text-xs text-amber-700">Taskmandu projects did not load. Reload the page to try again.</p>}
  </>;

  return <div className="space-y-3">
    <div className="flex items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Projects and tasks</h2><p className={`${muted} hidden sm:block`}>Each business is a Taskmandu project with its full list of tasks, including backlog. Pick tasks from here into a week.</p></div>
      <button type="button" className={btnSecondary} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>Filters{sel.selected.length ? ` (${sel.selected.length})` : ''}</button></div>
    {filtersOpen && <Card><FilterChips chips={bucketChips(ctx, doc.tasks)} selected={sel.selected} onToggle={sel.toggle} onReset={sel.reset} hint="Showing all tasks. Pick a badge to filter." /></Card>}
    <MasterDetail heading="Projects" noun="projects" value={picked} onChange={setPicked} footer={footer}
      entries={doc.projects.map((pr) => { const live = liveOf(pr.id); const n = sel.selected.length ? doc.tasks.filter((t) => t.pid === pr.id && passes(sel.selected, bucket(ctx, t))).length : live.length;
        return { key: String(pr.id), title: pr.name, meta: sel.selected.length ? `${n} matching` : `${n} task${n === 1 ? '' : 's'} · ${hr(live.reduce((a, t) => a + hours(t), 0))}` }; })}
      detail={(key) => detail(doc.projects.find((p) => String(p.id) === key)!)} />
  </div>;
}

const FIELD = (api: Props['api'], pr: Project, key: keyof Project, label: string, w = 'w-40', ph?: string) =>
  <label className={lbl}>{label}<input className={`${inputCls} mt-1 block w-full sm:${w}`} placeholder={ph} value={String(pr[key] ?? '')} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) (x as any)[key] = e.target.value; })} /></label>;
const NUM = (api: Props['api'], pr: Project, key: 'budget' | 'monthly_budget' | 'rev' | 'exp' | 'days', label: string, w = 'w-36', ph?: string) =>
  <label className={lbl}>{label}<NumField className={`mt-1 block w-full sm:${w}`} placeholder={ph} value={pr[key] ?? 0} onCommit={(n) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x[key] = n; })} /></label>;

export function ProjectEdit({ api, ctx, go, id }: Props & { id: number }) {
  const pr = ctx.doc.projects.find((p) => p.id === id); const sel = useChipSelection(); const { send, busy, msg } = useSend(api); const [adding, setAdding] = useState<number | null>(null);
  if (!pr) return <Warn>This project no longer exists.</Warn>;
  const all = ctx.doc.tasks.filter((t) => t.pid === pr.id), live = all.filter((t) => state(ctx, t) !== 'cancelled');
  const ts = all.filter((t) => passes(sel.selected, bucket(ctx, t)));
  const c = live.reduce((a, t) => a + cost(ctx, t), 0), u = pr.budget ? Math.round(c / pr.budget * 100) : 0;
  const unsent = live.filter((t) => !t.tmid && t.title.trim() && ctx.people.find((p) => p.id === t.who)?.employee_id);
  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Edit project</h2><p className={muted}>Each task has one person and one due date. All subtasks are done by that person. Changes save automatically.</p></div>
      <button type="button" className={btnSecondary} onClick={() => go({ v: 'projects' })}>‹ Projects</button></div>
    <Card>
      <div className="flex flex-wrap gap-3"><label className={lbl}>Work type<select className={`${inputCls} mt-1 block`} value={pr.kind ?? 'internal'} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.kind = e.target.value as 'internal' | 'client'; })}><option value="internal">Internal business</option><option value="client">External client</option></select></label>{pr.kind === 'client' && <>{FIELD(api, pr, 'client_name', 'Client name', 'w-52')}<label className={lbl}>Whole-project estimate (hours)<NumField className="mt-1 block w-36" value={pr.estimate_hours ?? 0} onCommit={(n) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.estimate_hours = n; })} /></label></>}{FIELD(api, pr, 'name', 'Project name', 'w-60')}{FIELD(api, pr, 'to', 'Prepared for', 'w-48', 'Management')}{pr.kind === 'client' ? NUM(api, pr, 'budget', 'Project budget NPR') : NUM(api, pr, 'monthly_budget', 'Monthly budget NPR', 'w-40', 'per month')}{FIELD(api, pr, 'svc', 'Service', 'w-32', 'Website')}{NUM(api, pr, 'rev', 'Revenue charged NPR', 'w-40', 'blank = quote')}{NUM(api, pr, 'exp', 'Direct expenses NPR')}
        <label className={lbl}>Income month<input type="month" className={`${inputCls} mt-1 block`} value={pr.month} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.month = e.target.value; })} /></label>{NUM(api, pr, 'days', 'Days to finish', 'w-28')}</div>
      {pr.kind === 'client' && <label className={`${lbl} mt-3 block`}>Link to an existing Taskmandu project<select className={`${inputCls} mt-1 block w-full max-w-md`} value={pr.taskmandu_project_id ?? ''} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.taskmandu_project_id = e.target.value || null; })}><option value="">Not linked yet — keep tasks in PM only</option>{api.projects.filter((p) => p._id === pr.taskmandu_project_id || !ctx.doc.projects.some((other) => other.id !== pr.id && other.taskmandu_project_id === p._id)).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select><span className={muted}>Linking allows you to publish approved PM tasks to this Taskmandu project. It does not create or send tasks by itself. If the client project is not listed, create it in Taskmandu first, then reload this page.</span></label>}
      <label className={`${lbl} mt-3`}>Summary for the proposal<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={pr.sum} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.sum = e.target.value; })} /></label>
      <label className={`${lbl} mt-2`}>Assumptions and terms<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={pr.terms} onChange={(e) => api.update((d) => { const x = d.projects.find((p) => p.id === pr.id); if (x) x.terms = e.target.value; })} /></label>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2" style={{ width: `${Math.min(100, u)}%`, background: u > 100 ? '#dc2626' : u > 80 ? '#f59e0b' : '#16a34a' }} /></div>
      <p className={muted}>{money(c)} planned for all tasks (full estimates)</p></Card>
    <ProjectMoney api={api} ctx={ctx} pid={pr.id} ym={ctx.today.slice(0, 7)} />
    <div className="flex flex-wrap items-center gap-3"><H2>Tasks ({ts.length})</H2>
      <div className="basis-full"><FilterChips chips={bucketChips(ctx, all)} selected={sel.selected} onToggle={sel.toggle} onReset={sel.reset} hint="Showing all tasks. Pick a badge to filter." /></div>
      <span className="ml-auto flex flex-wrap gap-2"><ImportExisting api={api} ctx={ctx} pid={pr.id} /><PlanAll api={api} ctx={ctx} pid={pr.id} /><button type="button" className={btnSecondary} onClick={() => api.update((d) => { const t = newTask(d, pr.id); d.tasks.push(t); setAdding(t.id); })}>+ Add task</button>
        <button type="button" className={btnPrimary} disabled={busy || !unsent.length} onClick={() => send(unsent.map((t) => t.id), false)}>{busy ? 'Sending…' : `Send ${unsent.length} to Taskmandu${pr.taskmandu_project_id ? '' : ' (creates the project there)'}`}</button></span></div>
    {(() => { const bare = [...new Set(live.map((t) => ctx.people.find((p) => p.id === t.who)).filter((p) => p && !p.monthly).map((p) => p!.name))]; return bare.length ? <Warn>No cost rate yet for {bare.join(', ')}, so their tasks show NPR 0. Set monthly cost in Staff rates.</Warn> : null; })()}
    {pr.kind === 'client' && !pr.taskmandu_project_id && <Warn tone="i">This project is not in Taskmandu yet. Sending its tasks creates it there (or links the one with the same name).</Warn>}
    {msg && <Warn tone="i">{msg}</Warn>}
    <NewTaskForm api={api} ctx={ctx} projectName={pr.name} id={adding} onClose={() => setAdding(null)} send={send} busy={busy} />
    {ts.filter((t) => t.id !== adding).map((t) => <TaskEditor key={t.id} api={api} ctx={ctx} task={t} send={send} busy={busy} />)}
    {!ts.length && <Card><p className="text-sm text-slate-500">No tasks match this filter. Add a task, or clear the filter above.</p></Card>}
  </div>;
}
