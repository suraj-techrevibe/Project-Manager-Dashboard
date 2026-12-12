import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { WEEK_EXAMPLE, WEEK_TEMPLATE, parseWeekText, type WeekPaste } from '../../../lib/parseWeekText';
import { PHASES, PRIORITIES, hours, hr, num, sameName, type Doc, type Project, type Task } from '../../../lib/pmPlan';
import { editPlan } from './planOps';
import { Card, Warn, inputCls, lbl, muted, type Props } from './shared';

type Row = { key: number; on?: boolean; title: string; who: string; due: string; pri: string; desc: string; subs: { phase: string; title: string; hrs: number }[] };
type Group = { key: number; name: string; target: string; row: Row[]; project: WeekPaste['projects'][number]['project']; notes: string[] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const words = (v: string) => new Set(v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
const similar = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return false; let n = 0; x.forEach((w) => { if (y.has(w)) n++; }); return (2 * n) / (x.size + y.size) >= 0.6; };
const OPEN = (t: Task) => !['done', 'archived', 'cancelled'].includes(t.st);

/** Week tab: paste a whole weekly note (several projects, each with tasks) straight into this week. */
export default function WeekPasteView({ api, ctx, go, plan }: Props & { plan: number }) {
  const { doc } = ctx; const p = doc.plans.find((x) => x.id === plan);
  const [text, setText] = useState(''); const [copied, setCopied] = useState(false); const [error, setError] = useState('');
  const [parsed, setParsed] = useState<WeekPaste | null>(null); const [groups, setGroups] = useState<Group[]>([]);
  const free = api.projects.filter((x) => !doc.projects.some((y) => y.taskmandu_project_id === x._id));
  if (!p || p.status === 'closed') return <Warn>This week is closed or no longer exists.</Warn>;

  const read = () => {
    const r = parseWeekText(text, ctx.people);
    if (!r.projects.length) { setError(r.notes[r.notes.length - 1] ?? 'Nothing to import.'); return; }
    setError(''); setParsed(r); let k = 0;
    setGroups(r.projects.map((g, i) => { const mine = doc.projects.find((x) => g.project.name && norm(x.name) === norm(g.project.name)); const other = free.find((x) => g.project.name && norm(x.name) === norm(g.project.name));
      return { key: i, name: g.project.name ?? '', target: mine ? String(mine.id) : other ? `tm:${other._id}` : 'new', project: g.project, notes: g.notes, row: g.tasks.map((t) => ({ key: k++, title: t.title, who: t.owner.id, due: t.due, pri: t.pri, desc: t.desc, subs: t.subs })) }; }));
  };
  const copy = async () => { try { await navigator.clipboard.writeText(WEEK_TEMPLATE); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { setText(WEEK_TEMPLATE); } };
  const setG = (key: number, fn: (g: Group) => Group) => setGroups((l) => l.map((g) => (g.key === key ? fn(g) : g)));
  const setR = (gk: number, rk: number, patch: Partial<Row>) => setG(gk, (g) => ({ ...g, row: g.row.map((r) => (r.key === rk ? { ...r, ...patch } : r)) }));
  const match = (g: Group, r: Row) => { const pid = /^\d+$/.test(g.target) ? Number(g.target) : null; return doc.tasks.find((t) => (p.tids.includes(t.id) || (pid !== null && t.pid === pid && OPEN(t))) && (sameName(t.title, r.title) || similar(t.title, r.title))); };
  const included = (g: Group, r: Row) => r.on ?? !match(g, r);
  const all = groups.flatMap((g) => g.row.filter((r) => included(g, r)).map((r) => ({ g, r })));
  const totalH = all.reduce((a, { r }) => a + r.subs.reduce((x, s) => x + num(s.hrs), 0), 0);
  const blocker = api.save === 'conflict' ? 'Reload first: the workspace changed somewhere else.'
    : groups.some((g) => g.target === 'new' && !g.name.trim() && g.row.some((r) => included(g, r))) ? 'Give every new project a name or choose an existing one.'
    : all.some(({ r }) => !r.title.trim()) ? 'Every ticked task needs a title.' : !all.length ? 'Tick at least one task.' : '';

  const create = () => {
    const late: { id: number; h: number }[] = []; const isDraft = p.status === 'draft';
    api.update((d: Doc) => {
      const plan_ = d.plans.find((x) => x.id === p.id)!;
      groups.forEach((g) => {
        const rows = g.row.filter((r) => included(g, r)); if (!rows.length) return;
        let pr: Project | undefined = /^\d+$/.test(g.target) ? d.projects.find((x) => x.id === Number(g.target)) : undefined;
        if (!pr) { const tm = g.target.startsWith('tm:') ? api.projects.find((x) => x._id === g.target.slice(3)) : undefined; const src = g.project;
          pr = { id: d.nid++, taskmandu_project_id: tm?._id ?? null, name: g.name.trim() || tm?.name || '', to: src.to ?? 'Management', sum: src.sum ?? '', terms: src.terms ?? '', budget: src.budget ?? 0, svc: src.svc ?? '', rev: src.rev ?? 0, exp: src.exp ?? 0, month: '', days: src.days ?? 0, kind: src.kind ?? 'internal' };
          if (src.client_name) (pr as Project).client_name = src.client_name; if (src.estimate_hours) (pr as Project).estimate_hours = src.estimate_hours; d.projects.push(pr); }
        rows.forEach((r) => { const task: Task = { id: d.nid++, pid: pr!.id, title: r.title.trim(), desc: r.desc, who: r.who, due: r.due, pri: r.pri, st: 'todo', doneOn: '', subs: (r.subs.length ? r.subs : [{ phase: 'Build', title: '', hrs: 0 }]).map((s) => ({ id: d.nid++, phase: s.phase, title: s.title, hrs: num(s.hrs), act: '' as const })) };
          d.tasks.push(task); if (isDraft) { plan_.tids.push(task.id); plan_.allocations ??= {}; plan_.allocations[String(task.id)] = hours(task); } else late.push({ id: task.id, h: hours(task) }); });
      });
    });
    if (late.length) editPlan(api, p.id, (x) => { x.allocations ??= {}; late.forEach((l) => { if (!x.tids.includes(l.id)) x.tids.push(l.id); x.allocations![String(l.id)] = l.h; }); });
    go({ v: 'week', id: p.id });
  };

  const back = <button type="button" className={btnSecondary} onClick={() => go({ v: 'week', id: p.id })}>‹ Back to the week</button>;
  if (!parsed) return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Paste weekly plan · {p.name}</h2><p className={muted}>Paste the whole week at once: every project with its tasks. Projects are matched by name; unknown ones are created. Nothing is saved until you check it and press Create.</p></div>{back}</div>
    <Card>
      <div className="mb-2 flex flex-wrap gap-2"><button type="button" className={btnSecondary} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy blank template'}</button><button type="button" className={btnSecondary} onClick={() => setText(WEEK_TEMPLATE)}>Type into the template here</button><button type="button" className={btnSecondary} onClick={() => setText(WEEK_EXAMPLE)}>Show a filled example</button></div>
      <textarea aria-label="Weekly plan note" rows={24} className={`${inputCls} w-full font-mono text-xs`} value={text} placeholder={WEEK_EXAMPLE} onChange={(e) => { setText(e.target.value); setError(''); }} />
      <p className={`${muted} mt-1`}>Start each project with PROJECT (or PROJECT: name) and each task with TASK 1 - title. Repeat as many times as needed. The WEEKLY PLAN block is optional here, because the tasks go into {p.name}. Phases: {PHASES.join(', ')}. Priority: {PRIORITIES.join(', ')}. Hours like 4h or 30m.</p>
      {error && <div className="mt-2"><Warn tone="r">{error}</Warn></div>}
      <div className="mt-3 flex justify-end"><button type="button" className={btnPrimary} disabled={!text.trim()} onClick={read}>Parse and check</button></div>
    </Card>
  </div>;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Check and create · {p.name}</h2><p className={muted}>{all.length} tasks · {hr(totalH)} will be added to this week{p.status === 'approved' ? ' (approved week: changes are logged against the baseline)' : ''}. Nothing is sent to Taskmandu.</p></div><button type="button" className={btnSecondary} onClick={() => setParsed(null)}>‹ Back to the note</button></div>
    {[...parsed.notes, ...groups.flatMap((g) => g.notes)].length > 0 && <Warn>{[...parsed.notes, ...groups.flatMap((g) => g.notes)].map((n) => <div key={n}>{n}</div>)}</Warn>}
    {groups.map((g) => <Card key={g.key}>
      <div className="flex flex-wrap items-end gap-3"><label className={lbl}>Project<select className={`${inputCls} mt-1 block w-64`} value={g.target} onChange={(e) => setG(g.key, (x) => ({ ...x, target: e.target.value }))}><option value="new">+ New project{g.name ? `: ${g.name}` : ''}</option>{doc.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}{free.length > 0 && <optgroup label="More from Taskmandu">{free.map((x) => <option key={x._id} value={`tm:${x._id}`}>{x.name}</option>)}</optgroup>}</select></label>
        {g.target === 'new' && <label className={lbl}>New project name<input className={`${inputCls} mt-1 block w-60 ${g.name.trim() ? '' : '!border-red-400'}`} value={g.name} onChange={(e) => setG(g.key, (x) => ({ ...x, name: e.target.value }))} /></label>}</div>
      <div className="mt-3 space-y-2">{g.row.map((r) => { const dup = match(g, r); return <div key={r.key} className="rounded-xl border border-slate-200 p-2.5">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={included(g, r)} onChange={(e) => setR(g.key, r.key, { on: e.target.checked })} /><input aria-label="Task title" className={`${inputCls} min-w-0 flex-1 !py-1`} value={r.title} onChange={(e) => setR(g.key, r.key, { title: e.target.value })} />{dup && <span className="text-xs font-medium text-amber-700">Looks like “{dup.title}”, already {p.tids.includes(dup.id) ? 'in this week' : 'in the project'}</span>}</label>
        <div className="mt-2 flex flex-wrap items-center gap-3 pl-6 text-xs">
          <label className={lbl}>Owner<select className={`${inputCls} ml-1 !py-1`} value={r.who} onChange={(e) => setR(g.key, r.key, { who: e.target.value })}><option value="">Unassigned</option>{ctx.people.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className={lbl}>Due<input type="date" className={`${inputCls} ml-1 !py-1`} value={r.due} onChange={(e) => setR(g.key, r.key, { due: e.target.value })} /></label>
          <label className={lbl}>Priority<select className={`${inputCls} ml-1 !py-1`} value={r.pri} onChange={(e) => setR(g.key, r.key, { pri: e.target.value })}>{PRIORITIES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <span className={muted}>{hr(r.subs.reduce((a, s) => a + num(s.hrs), 0))}{r.subs.filter((s) => s.title).length ? ` · ${r.subs.filter((s) => s.title).length} subtasks` : ''}</span></div>
      </div>; })}</div>
    </Card>)}
    {blocker && <Warn tone="w">{blocker}</Warn>}
    <div className="flex justify-end gap-2">{back}<button type="button" className={btnPrimary} disabled={!!blocker} onClick={create}>Create {all.length} tasks in {p.name}</button></div>
  </div>;
}
