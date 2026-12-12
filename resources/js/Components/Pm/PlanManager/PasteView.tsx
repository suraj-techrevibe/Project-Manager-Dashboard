import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import TaskForm from '../TaskForm';
import { PLAN_EXAMPLE, PLAN_TEMPLATE, parsePlanText, type PastedPlan, type PastedProject, type PastedTask, type PastedWeek, type ProjectKey } from '../../../lib/parsePlanText';
import { nextWeekStartAfter, weekEnd, PHASES, PRIORITIES, blankStaff, hours, hr, money, num, rate, person, sameName, type Doc, type Project, type Task } from '../../../lib/pmPlan';
import { editPlan } from './planOps';
import { PersonPicker } from './TaskEditor';
import { Card, H2, NumField, Warn, inputCls, lbl, muted, type Props } from './shared';

type Row = PastedTask & { key: number; on?: boolean; who: string };
const TEXT: [ProjectKey, string, string][] = [['name', 'Project name', 'w-60'], ['client_name', 'Client name', 'w-52'], ['svc', 'Service', 'w-32'], ['to', 'Prepared for', 'w-48']];
const NUMS: [ProjectKey, string][] = [['budget', 'Budget NPR'], ['rev', 'Revenue charged NPR'], ['exp', 'Direct expenses NPR'], ['estimate_hours', 'Whole-project estimate (hours)'], ['days', 'Days to finish']];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Paste a full plan note, check the prefilled fields, then create the project details, tasks and weekly plan in one go. */
export default function PasteView({ api, ctx, go, id, forPlan }: Props & { id?: number; forPlan?: number }) {
  const { doc } = ctx;
  const target_ = forPlan ? doc.plans.find((p) => p.id === forPlan && p.status !== 'closed') : undefined;
  const [paste, setPaste] = useState('');
  const [parsed, setParsed] = useState<PastedPlan | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [target, setTarget] = useState('');
  const [edits, setEdits] = useState<PastedProject>({});
  const [planPick, setPlanPick] = useState(target_ ? String(target_.id) : '');
  const [week, setWeek] = useState<PastedWeek>({ name: '', start: '', end: '', notes: '' });
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');

  const free = api.projects.filter((p) => !doc.projects.some((x) => x.taskmandu_project_id === p._id));
  const existing: Project | undefined = /^\d+$/.test(target) ? doc.projects.find((p) => p.id === Number(target)) : undefined;
  const tm = target.startsWith('tm:') ? api.projects.find((p) => p._id === target.slice(3)) : undefined;
  const drafts = doc.plans.filter((p) => p.status === 'draft');

  const matchTarget = (name?: string, kind?: string) => {
    if (id !== undefined && doc.projects.some((p) => p.id === id)) return String(id);
    if (!name) return '';
    const mine = doc.projects.find((p) => norm(p.name) === norm(name)); if (mine) return String(mine.id);
    const other = free.find((p) => norm(p.name) === norm(name)); if (other) return `tm:${other._id}`;
    return kind === 'client' ? 'client' : '';
  };

  const read = () => {
    const r = parsePlanText(paste, ctx.people);
    if (!r.tasks.length && !Object.keys(r.project).length) { setError(r.notes[r.notes.length - 1] ?? 'Nothing to import.'); return; }
    setError(''); setParsed(r); setEdits({}); setTarget(matchTarget(r.project.name, r.project.kind));
    setRows(r.tasks.map((t, key) => ({ ...t, key, who: t.owner.id })));
    if (target_) { setWeek({ name: '', start: '', end: '', notes: '' }); setPlanPick(String(target_.id)); }
    else if (r.week) {
      const start = r.week.start || (r.week.end ? addDays(r.week.end, -5) : addDays(ctx.today, (7 - new Date(`${ctx.today}T00:00:00Z`).getUTCDay()) % 7));
      setWeek({ name: r.week.name || 'New plan', start, end: r.week.end || addDays(start, 5), notes: r.week.notes });
      const same = drafts.find((p) => r.week!.name && sameName(p.name, r.week!.name));
      setPlanPick(same ? String(same.id) : 'new');
    } else { setWeek({ name: '', start: '', end: '', notes: '' }); setPlanPick(''); }
    window.scrollTo({ top: 0 });
  };

  const copy = async (what: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(what); window.setTimeout(() => setCopied(''), 2000); }
    catch { setPaste(value); setCopied(''); }
  };

  /** What a project box shows: what you typed, else what the project already has, else what was pasted. */
  const value = (k: ProjectKey): string | number => {
    if (edits[k] !== undefined) return edits[k]!;
    if (k === 'name') return existing?.name ?? tm?.name ?? parsed?.project.name ?? '';
    return (existing?.[k] as string | number | undefined) || parsed?.project[k] || (k === 'kind' ? (target === 'client' ? 'client' : 'internal') : k === 'to' ? 'Management' : '');
  };
  const set = (k: ProjectKey, v: string | number) => setEdits((e) => ({ ...e, [k]: v }));
  const row = (key: number, patch: Partial<Row>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  /** An existing task whose title shares at least 60% of its words with the pasted one: open tasks of the project, plus anything already in the chosen week. */
  const planTarget = planPick && planPick !== 'new' ? doc.plans.find((p) => p.id === Number(planPick)) : undefined;
  const words = (v: string) => new Set(v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
  const similar = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return false; let n = 0; x.forEach((w) => { if (y.has(w)) n++; }); return (2 * n) / (x.size + y.size) >= 0.6; };
  const matchOf = (r: Row) => doc.tasks.find((t) => ((existing && t.pid === existing.id && !['done', 'archived', 'cancelled'].includes(t.st)) || planTarget?.tids.includes(t.id)) && (sameName(t.title, r.title) || similar(t.title, r.title)));
  const duplicate = (r: Row) => !!matchOf(r);
  const included = (r: Row) => r.on ?? !duplicate(r);
  const chosen = rows.filter(included);
  const totalH = chosen.reduce((a, r) => a + r.subs.reduce((x, s) => x + num(s.hrs), 0), 0);
  const totalC = chosen.reduce((a, r) => a + r.subs.reduce((x, s) => x + num(s.hrs), 0) * rate(person(ctx, r.who)), 0);

  const blocker = api.save === 'conflict' ? 'Reload first: the workspace changed somewhere else.'
    : !target ? 'Choose which business these tasks belong to.'
    : target === 'client' && !String(value('name')).trim() ? 'Give the new client project a name.'
    : chosen.some((r) => !r.title.trim()) ? 'Every ticked task needs a title.'
    : planPick === 'new' && (!week.name.trim() || !week.start || !week.end || week.end < week.start) ? 'Give the weekly plan a name and valid dates.'
    : '';

  const create = () => {
    let pid = 0, planId = 0; const late: { id: number; h: number }[] = []; const lateId = target_ && target_.status !== 'draft' && planPick === String(target_.id) ? target_.id : 0;
    api.update((d: Doc) => {
      let pr = existing ? d.projects.find((p) => p.id === existing.id) : undefined;
      if (!pr) {
        pr = { id: d.nid++, taskmandu_project_id: tm?._id ?? null, name: '', to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: target === 'client' ? 'client' : 'internal' };
        d.projects.push(pr);
      }
      pid = pr.id;
      pr.name = String(value('name')).trim() || pr.name;
      pr.kind = value('kind') as 'internal' | 'client';
      (['client_name', 'svc', 'to', 'sum', 'terms'] as const).forEach((k) => { const v = String(value(k)); if (v || edits[k] !== undefined) pr![k] = v; });
      NUMS.forEach(([k]) => { const v = num(value(k)); if (v || edits[k] !== undefined) (pr as any)[k] = v; });

      let plan = planPick && planPick !== 'new' ? d.plans.find((p) => p.id === Number(planPick) && p.status === 'draft') : undefined;
      if (planPick === 'new') { plan = { id: d.nid++, name: week.name.trim(), start: week.start, end: week.end, notes: week.notes, tids: [], base: [], status: 'draft' }; d.plans.push(plan); }
      planId = plan?.id ?? 0;

      chosen.forEach((r) => {
        const task: Task = { id: d.nid++, pid, title: r.title.trim(), desc: r.desc, who: r.who, due: r.due, pri: r.pri, st: 'todo', doneOn: '',
          subs: (r.subs.length ? r.subs : [{ phase: 'Build', title: '', hrs: 0 }]).map((s) => ({ id: d.nid++, phase: s.phase, title: s.title, hrs: num(s.hrs), act: '' as const })) };
        d.tasks.push(task);
        if (lateId) late.push({ id: task.id, h: hours(task) });
        if (plan) { plan.tids.push(task.id); plan.allocations ??= {}; plan.allocations[String(task.id)] = hours(task); }
      });
    });
    if (!pid) return;
    if (lateId && late.length) editPlan(api, lateId, (x) => { x.allocations ??= {}; late.forEach((l) => { if (!x.tids.includes(l.id)) x.tids.push(l.id); x.allocations![String(l.id)] = l.h; }); });
    if (target_) { go({ v: 'week', id: target_.id }); return; }
    go(planId ? { v: 'edit', id: planId } : { v: 'pedit', id: pid });
  };

  if (!parsed) return <div className="space-y-4">
    <div><h2 className="text-base font-semibold text-slate-900">Paste plan</h2><p className={muted}>Paste your full note in the template below and the fields fill themselves. Every section and line is optional. Nothing is saved until you check it and press Create.</p></div>
    <Card>
      <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} onClick={() => void copy('template', PLAN_TEMPLATE)}>{copied === 'template' ? 'Copied' : 'Copy blank template'}</button>
        <button type="button" className={btnSecondary} onClick={() => setPaste(PLAN_TEMPLATE)}>Type into the template here</button>
        <button type="button" className={btnSecondary} onClick={() => setPaste(PLAN_EXAMPLE)}>Show a filled example</button>
      </div>
      <textarea aria-label="Plan note" rows={22} className={`${inputCls} w-full font-mono text-xs`} value={paste} placeholder={PLAN_EXAMPLE} onChange={(e) => { setPaste(e.target.value); setError(''); }} />
      <p className={`${muted} mt-1`}>Phases: {PHASES.join(', ')}. Priority: {PRIORITIES.join(', ')}. Hours like 4h, 1.5h or 30m. Dates like 9 Dec 2026, 09/12/2026 or Friday. Add TASK 3, TASK 4 and so on as needed.</p>
      {error && <div className="mt-2"><Warn tone="r">{error}</Warn></div>}
      <div className="mt-3 flex justify-end"><button type="button" className={btnPrimary} disabled={!paste.trim()} onClick={read}>Parse and fill the fields</button></div>
    </Card>
  </div>;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Check and create</h2><p className={muted}>Edit anything below. Nothing is sent to Taskmandu.</p></div>
      <button type="button" className={btnSecondary} onClick={() => setParsed(null)}>‹ Back to the note</button></div>
    {parsed.notes.length > 0 && <Warn>{parsed.notes.map((n) => <div key={n}>{n}</div>)}</Warn>}

    <Card><H2>Project</H2>
      <label className={`${lbl} mt-2`}>Business for these tasks<select className={`${inputCls} mt-1 block w-full max-w-md ${target ? '' : '!border-red-400'}`} value={target} onChange={(e) => { setTarget(e.target.value); setEdits({}); }}>
        <option value="">{parsed.project.name ? `“${parsed.project.name}” was not found, choose one…` : 'Choose a business…'}</option>
        {doc.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        {free.length > 0 && <optgroup label="More from Taskmandu">{free.map((p) => <option key={p._id} value={`tm:${p._id}`}>{p.name}</option>)}</optgroup>}
        <option value="client">+ New client project (kept here until linked)</option></select></label>
      {target && <>
        {existing && <p className={`${muted} mt-1`}>Boxes keep what this project already has. Empty ones are filled from your note.</p>}
        <div className="mt-3 flex flex-wrap gap-3">
          <label className={lbl}>Work type<select className={`${inputCls} mt-1 block`} value={String(value('kind'))} onChange={(e) => set('kind', e.target.value)}><option value="internal">Internal business</option><option value="client">External client</option></select></label>
          {TEXT.filter(([k]) => k !== 'client_name' || value('kind') === 'client').map(([k, l, w]) => <label key={k} className={lbl}>{l}<input className={`${inputCls} mt-1 block ${w}`} value={String(value(k))} onChange={(e) => set(k, e.target.value)} /></label>)}
          {NUMS.map(([k, l]) => <label key={k} className={lbl}>{l}<NumField className="mt-1 block w-40" value={num(value(k))} onCommit={(n) => set(k, n)} /></label>)}
        </div>
        <label className={`${lbl} mt-3`}>Summary for the proposal<textarea className={`${inputCls} mt-1 w-full`} rows={3} value={String(value('sum'))} onChange={(e) => set('sum', e.target.value)} /></label>
        <label className={`${lbl} mt-2`}>Assumptions and terms<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={String(value('terms'))} onChange={(e) => set('terms', e.target.value)} /></label>
      </>}
    </Card>

    <Card><H2>Weekly plan</H2>
      <div className="mt-2 flex flex-wrap gap-3">
        <label className={lbl}>Add these tasks to<select className={`${inputCls} mt-1 block w-64`} value={planPick} onChange={(e) => { setPlanPick(e.target.value); if (e.target.value === 'new' && !week.start) { const start = nextWeekStartAfter(ctx.today); setWeek({ name: 'New plan', start, end: weekEnd(start), notes: '' }); } }}>
          <option value="">Backlog only (no weekly plan)</option><option value="new">New weekly plan</option>{drafts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}{target_ && target_.status !== 'draft' && <option value={target_.id}>{target_.name} (approved)</option>}</select></label>
        {planPick === 'new' && <>
          <label className={lbl}>Name<input className={`${inputCls} mt-1 block w-60`} value={week.name} onChange={(e) => setWeek({ ...week, name: e.target.value })} /></label>
          <label className={lbl}>Start<input type="date" className={`${inputCls} mt-1 block`} value={week.start} onChange={(e) => setWeek({ ...week, start: e.target.value })} /></label>
          <label className={lbl}>End<input type="date" className={`${inputCls} mt-1 block`} value={week.end} onChange={(e) => setWeek({ ...week, end: e.target.value })} /></label>
        </>}
      </div>
      {planPick === 'new' && <label className={`${lbl} mt-2`}>Notes<textarea className={`${inputCls} mt-1 w-full`} rows={2} value={week.notes} onChange={(e) => setWeek({ ...week, notes: e.target.value })} /></label>}
    </Card>

    <H2>Tasks ({chosen.length} of {rows.length}) · {hr(totalH)} · {money(totalC)}</H2>
    {rows.map((r) => {
      const unmatched = !r.who && r.ownerText;
      const sub = (i: number, patch: Partial<Row['subs'][number]>) => row(r.key, { subs: r.subs.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
      return <div key={r.key} className={`rounded-xl bg-white ${included(r) ? '' : 'opacity-60'}`}>
        <label className="flex items-center gap-2 px-1 pb-1 text-sm"><input type="checkbox" checked={included(r)} onChange={(e) => row(r.key, { on: e.target.checked })} />Create this task{duplicate(r) && <span className="text-xs font-medium text-amber-700">Looks like \u201c{matchOf(r)?.title}\u201d, already {planTarget?.tids.includes(matchOf(r)!.id) ? 'in this week' : 'in the project'}</span>}</label>
        <TaskForm index={r.key} title={r.title} onTitle={(v) => row(r.key, { title: v })} description={r.desc} onDescription={(v) => row(r.key, { desc: v })}
          owner={<PersonPicker api={api} ctx={ctx} value={r.who} onChange={(v) => row(r.key, { who: v })} label="Owner" from={r.due} />}
          priority={<select aria-label="Priority" className={inputCls} value={r.pri} onChange={(e) => row(r.key, { pri: e.target.value })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>}
          due={<input type="date" aria-label="Due date" className={`${inputCls} ${r.due ? '' : '!border-red-400'}`} value={r.due} onChange={(e) => row(r.key, { due: e.target.value })} />}
          notices={<>
            {unmatched && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-700"><span>{r.owner.hint ?? `Pasted owner “${r.ownerText}”.`}</span>
              <button type="button" className="underline" onClick={() => {
                const name = r.ownerText.trim(); const same = ctx.people.find((p) => sameName(p.name, name)); let who = same?.id ?? '';
                if (!same) api.update((d) => { who = `c:${d.nid++}`; d.staff.push(blankStaff({ id: who, name })); });
                if (who) setRows((l) => l.map((x) => (!x.who && sameName(x.ownerText, name) ? { ...x, who } : x)));
              }}>Add “{r.ownerText}” as outside person</button></div>}
            {!unmatched && r.who === r.owner.id && r.owner.hint && <p className="mt-2 text-xs text-amber-700">{r.owner.hint}</p>}
          </>}
          subtaskCols="md:grid-cols-[130px_1fr_80px_40px]" subtaskHeaders={['Phase', 'Subtask', 'Plan h', '']}
          onAddSubtask={() => row(r.key, { subs: [...r.subs, { phase: 'Build', title: '', hrs: 0 }] })}
          subtasks={r.subs.map((s, i) => ({ key: `${i}/${r.subs.length}`, cells: [
            <select aria-label="Phase" className={`${inputCls} w-full`} value={s.phase} onChange={(e) => sub(i, { phase: e.target.value })}>{PHASES.map((p) => <option key={p}>{p}</option>)}</select>,
            <input aria-label="Subtask" className={`${inputCls} w-full`} placeholder="Subtask" value={s.title} onChange={(e) => sub(i, { title: e.target.value })} />,
            <NumField className="w-full" aria-label="Planned hours" step="0.25" value={s.hrs} onCommit={(n) => sub(i, { hrs: n })} />,
            <button type="button" className={`${btnSecondary} !px-0`} aria-label="Remove subtask" onClick={() => row(r.key, { subs: r.subs.filter((_, j) => j !== i) })}>×</button>,
          ] }))}
        />
      </div>;
    })}
    {!rows.length && <Card><p className="text-sm text-slate-500">No TASK blocks found, so only the project details will be saved.</p></Card>}
    <div className="flex flex-wrap items-center justify-end gap-3">{blocker && <span className="text-xs text-red-700">{blocker}</span>}
      <button type="button" className={btnPrimary} disabled={!!blocker} onClick={create}>{chosen.length ? `Create ${chosen.length} task${chosen.length === 1 ? '' : 's'}` : 'Save project details'}</button></div>
  </div>;
}
