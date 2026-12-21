import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { WEEK_NOTE_TEMPLATE, parseTaskNote } from '../../../lib/parseTaskNote';
import { LABELS, PHASES, PRIORITIES, hr, num, sameName, type Doc, type Label, type Project, type Task } from '../../../lib/pmPlan';
import { editPlan } from './planOps';
import { noteSubs } from './TaskEditor';
import { Card, Warn, inputCls, lbl, muted, type Props } from './shared';

type SubRow = { phase: string; title: string; hrs: number };
type Row = { key: number; on?: boolean; title: string; who: string; due: string; pri: string; desc: string; subs: SubRow[]; target: string; projectText: string };
const words = (v: string) => new Set(v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
const similar = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return false; let n = 0; x.forEach((w) => { if (y.has(w)) n++; }); return (2 * n) / (x.size + y.size) >= 0.6; };
const OPEN = (t: Task) => !['done', 'archived', 'cancelled'].includes(t.st);
const total = (r: Row) => r.subs.reduce((a, s) => a + num(s.hrs), 0);

/** Week tab: paste a whole week in the same TASK format as the New task form (each task names its Project); every task arrives filled like that form. */
export default function WeekPasteView({ api, ctx, go, plan }: Props & { plan: number }) {
  const { doc } = ctx; const p = doc.plans.find((x) => x.id === plan);
  const [text, setText] = useState(''); const [copied, setCopied] = useState(false); const [label, setLabel] = useState<Label>(p?.label ?? 'important'); const [error, setError] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null); const [notes, setNotes] = useState<string[]>([]); const [names, setNames] = useState<Record<string, string>>({});
  const free = api.projects.filter((x) => !doc.projects.some((y) => y.taskmandu_project_id === x._id));
  if (!p || p.status === 'closed') return <Warn>This week is closed or no longer exists.</Warn>;

  const read = () => {
    const staff = ctx.people.map((x) => ({ employeeId: x.employee_id ?? x.id, name: x.name })) as any[];
    const projs = [...doc.projects.map((x) => ({ _id: `doc:${x.id}`, name: x.name })), ...free.map((x) => ({ _id: x._id, name: x.name }))] as any[];
    const r = parseTaskNote(text, staff, projs);
    if (!r.tickets.length) { setError(r.warnings[0] ?? 'Nothing to import.'); return; }
    setError(''); setNotes(r.warnings.filter((w) => !/not in Taskmandu\. Pick it in the form/.test(w)));
    const nm: Record<string, string> = {};
    setRows(r.tickets.map((tk, i) => {
      const who = ctx.people.find((x) => (x.employee_id ?? x.id) === tk.assigneeId)?.id ?? '';
      const target = tk.projectId ? (tk.projectId.startsWith('doc:') ? tk.projectId.slice(4) : `tm:${tk.projectId}`) : 'new';
      if (!tk.projectId) nm[r.projectTexts[i] || ''] = r.projectTexts[i] || '';
      return { key: i, title: tk.title, who, due: tk.dueDate && (tk.dueDate < p.start || tk.dueDate > p.end) ? p.end : tk.dueDate || p.end, pri: tk.priority === 'Critical' ? 'Critical' : tk.priority, desc: tk.description, subs: noteSubs(tk, r.subHours[i]).map(({ phase, title, hrs }) => ({ phase, title, hrs })), target, projectText: r.projectTexts[i] || '' };
    }));
    setNames(nm);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(WEEK_NOTE_TEMPLATE); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { setText(WEEK_NOTE_TEMPLATE); } };
  const setR = (key: number, patch: Partial<Row>) => setRows((l) => l && l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setSub = (key: number, i: number, patch: Partial<SubRow>) => setRows((l) => l && l.map((r) => (r.key === key ? { ...r, subs: r.subs.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : r)));
  const match = (r: Row) => { const pid = /^\d+$/.test(r.target) ? Number(r.target) : null; return doc.tasks.find((t) => (p.tids.includes(t.id) || (pid !== null && t.pid === pid && OPEN(t))) && (sameName(t.title, r.title) || similar(t.title, r.title))); };
  const included = (r: Row) => r.on ?? !match(r);
  const chosen = (rows ?? []).filter(included);
  const newName = (r: Row) => (names[r.projectText] ?? r.projectText).trim();
  const blocker = api.save === 'conflict' ? 'Reload first: the workspace changed somewhere else.'
    : chosen.some((r) => r.target === 'new' && !newName(r)) ? 'Every task needs a project: choose one or name a new one.'
    : chosen.some((r) => !r.title.trim()) ? 'Every ticked task needs a title.' : !chosen.length ? 'Tick at least one task.' : '';

  const create = () => {
    const late: { id: number; h: number }[] = []; const isDraft = p.status === 'draft';
    api.update((d: Doc) => {
      const plan_ = d.plans.find((x) => x.id === p.id)!; const made = new Map<string, number>();
      chosen.forEach((r) => {
        let pid: number | undefined = /^\d+$/.test(r.target) ? Number(r.target) : undefined;
        if (pid === undefined) {
          const tmId = r.target.startsWith('tm:') ? r.target.slice(3) : ''; const tm = tmId ? api.projects.find((x) => x._id === tmId) : undefined; const name = tm?.name ?? newName(r);
          const have = tmId ? d.projects.find((x) => x.taskmandu_project_id === tmId) : d.projects.find((x) => x.name.toLowerCase() === name.toLowerCase());
          pid = have?.id ?? made.get(name.toLowerCase());
          if (pid === undefined) { pid = d.nid++; made.set(name.toLowerCase(), pid); d.projects.push({ id: pid, taskmandu_project_id: tm?._id ?? null, name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' } as Project); }
        }
        const t: Task = { label, id: d.nid++, pid, title: r.title.trim(), desc: r.desc, who: r.who, due: r.due, pri: r.pri, st: 'todo', doneOn: '', subs: r.subs.map((s) => ({ id: d.nid++, phase: s.phase, title: s.title, hrs: num(s.hrs), act: '' as const })) };
        d.tasks.push(t); const h = t.subs.reduce((a, s) => a + num(s.hrs), 0);
        if (isDraft) { plan_.tids.push(t.id); plan_.allocations ??= {}; plan_.allocations[String(t.id)] = h; } else late.push({ id: t.id, h });
      });
    });
    if (late.length) editPlan(api, p.id, (x) => { x.allocations ??= {}; late.forEach((l) => { if (!x.tids.includes(l.id)) x.tids.push(l.id); x.allocations![String(l.id)] = l.h; }); });
    go({ v: 'week', id: p.id });
  };

  const back = <button type="button" className={btnSecondary} onClick={() => go({ v: 'week', id: p.id })}>‹ Back to the week</button>;
  if (!rows) return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Paste weekly plan · {p.name}</h2><p className={muted}>The same TASK format as the New task form, with a Project line on each task. Paste the whole week once: tasks are filled exactly like that form and added to this week. Nothing is saved until you check it and press Create.</p></div>{back}</div>
    <Card>
      <div className="mb-2 flex flex-wrap gap-2"><button type="button" className={btnSecondary} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy template (for an AI chatbot)'}</button><button type="button" className={btnSecondary} onClick={() => setText(WEEK_NOTE_TEMPLATE)}>Type into the template here</button></div>
      <textarea aria-label="Weekly plan note" rows={24} className={`${inputCls} w-full font-mono text-xs`} value={text} placeholder={WEEK_NOTE_TEMPLATE} onChange={(e) => { setText(e.target.value); setError(''); }} />
      <p className={`${muted} mt-1`}>Fields: Title, Project, Assignee, Priority, Due, Hours (split across the subtasks), Description, Subtasks (Phase: step | person | date, or Phase: step - 4h). Instead of a Project line on every task you can put PROJECT: name above a group of tasks. A WEEKLY PLAN header is ignored. Phases: {PHASES.join(', ')}.</p>
      {error && <div className="mt-2"><Warn tone="r">{error}</Warn></div>}
      <div className="mt-3 flex justify-end"><button type="button" className={btnPrimary} disabled={!text.trim()} onClick={read}>Parse and check</button></div>
    </Card>
  </div>;

  const byProject = new Map<string, Row[]>(); rows.forEach((r) => { const k = r.target === 'new' ? `new:${r.projectText}` : r.target; byProject.set(k, [...(byProject.get(k) ?? []), r]); });
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Check and create · {p.name}</h2><p className={muted}>{chosen.length} tasks · {hr(chosen.reduce((a, r) => a + total(r), 0))} will be added to this week{p.status === 'approved' ? ' (approved week: changes are logged against the baseline)' : ''}. Nothing is sent to Taskmandu.</p></div><button type="button" className={btnSecondary} onClick={() => setRows(null)}>‹ Back to the note</button></div>
    {notes.length > 0 && <Warn>{notes.map((n) => <div key={n}>{n}</div>)}</Warn>}
    {[...byProject.entries()].map(([k, list]) => <Card key={k}>
      <div className="flex flex-wrap items-end gap-3">
        <label className={lbl}>Project<select className={`${inputCls} mt-1 block w-64`} value={list[0].target} onChange={(e) => list.forEach((r) => setR(r.key, { target: e.target.value }))}><option value="new">+ New project{list[0].projectText ? `: ${list[0].projectText}` : ''}</option>{doc.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}{free.length > 0 && <optgroup label="More from Taskmandu">{free.map((x) => <option key={x._id} value={`tm:${x._id}`}>{x.name}</option>)}</optgroup>}</select></label>
        {list[0].target === 'new' && <label className={lbl}>New project name<input className={`${inputCls} mt-1 block w-60 ${(names[list[0].projectText] ?? list[0].projectText).trim() ? '' : '!border-red-400'}`} value={names[list[0].projectText] ?? list[0].projectText} onChange={(e) => setNames((n) => ({ ...n, [list[0].projectText]: e.target.value }))} /></label>}
      </div>
      <div className="mt-3 space-y-2">{list.map((r) => { const dup = match(r); return <div key={r.key} className="rounded-xl border border-slate-200 p-2.5">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={included(r)} onChange={(e) => setR(r.key, { on: e.target.checked })} /><input aria-label="Task title" className={`${inputCls} min-w-0 flex-1 !py-1`} value={r.title} onChange={(e) => setR(r.key, { title: e.target.value })} />{dup && <span className="text-xs font-medium text-amber-700">Looks like “{dup.title}”, already {p.tids.includes(dup.id) ? 'in this week' : 'in the project'}</span>}</label>
        <div className="mt-2 flex flex-wrap items-center gap-3 pl-6 text-xs">
          <label className={lbl}>Owner<select className={`${inputCls} ml-1 !py-1`} value={r.who} onChange={(e) => setR(r.key, { who: e.target.value })}><option value="">Unassigned</option>{ctx.people.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className={lbl}>Priority<select className={`${inputCls} ml-1 !py-1`} value={r.pri} onChange={(e) => setR(r.key, { pri: e.target.value })}>{PRIORITIES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className={lbl}>Due<input type="date" className={`${inputCls} ml-1 !py-1`} value={r.due} onChange={(e) => setR(r.key, { due: e.target.value })} /></label>
          <span className={muted}>{hr(total(r))} planned</span></div>
        <div className="mt-2 pl-6"><textarea aria-label="Description" rows={2} className={`${inputCls} w-full text-xs`} placeholder="Description" value={r.desc} onChange={(e) => setR(r.key, { desc: e.target.value })} /></div>
        <div className="mt-2 space-y-1 pl-6">{r.subs.map((s, i) => <div key={i} className="flex flex-wrap items-center gap-2 text-xs">
          <select aria-label="Phase" className={`${inputCls} !py-1`} value={s.phase} onChange={(e) => setSub(r.key, i, { phase: e.target.value })}>{PHASES.map((x) => <option key={x}>{x}</option>)}</select>
          <input aria-label="Subtask" className={`${inputCls} min-w-0 flex-1 !py-1`} placeholder="Subtask" value={s.title} onChange={(e) => setSub(r.key, i, { title: e.target.value })} />
          <input aria-label="Planned hours" type="number" min="0" step="0.25" className={`${inputCls} w-20 !py-1`} value={s.hrs} onChange={(e) => setSub(r.key, i, { hrs: Number(e.target.value) })} />
          <button type="button" className={`${btnSecondary} !px-2 !py-0.5`} aria-label="Remove subtask" onClick={() => setR(r.key, { subs: r.subs.filter((_, j) => j !== i) })}>×</button></div>)}
          <button type="button" className={`${btnSecondary} !px-2 !py-0.5 text-xs`} onClick={() => setR(r.key, { subs: [...r.subs, { phase: 'Build', title: '', hrs: 0 }] })}>+ Subtask</button></div>
      </div>; })}</div>
    </Card>)}
    {blocker && <Warn tone="w">{blocker}</Warn>}
    <div className="flex flex-wrap items-center justify-end gap-2"><label className={`${muted} flex items-center gap-1`}>Label these tasks<select aria-label="Label for the pasted tasks" className={`${inputCls} !py-1`} value={label} onChange={(e) => setLabel(e.target.value as Label)}>{LABELS.map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}</select></label>{back}<button type="button" className={btnPrimary} disabled={!!blocker} onClick={create}>Create {chosen.length} tasks in {p.name}</button></div>
  </div>;
}
