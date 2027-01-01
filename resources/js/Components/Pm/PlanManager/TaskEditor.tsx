import { useEffect, useRef, useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import TaskForm from '../TaskForm';
import Linkify from '../Linkify';
import { PHASES, PRIORITIES, blankStaff, cost, hours, hr, leaveIn, leaveText, money, type Ctx, type Doc, type Plan, type Task } from '../../../lib/pmPlan';
import { addStandardPhases, findTask, newTask, setState } from './actions';
import { TASK_NOTE_TEMPLATE, parseTaskNote } from '../../../lib/parseTaskNote';
import { ConfirmButton, NumField, SentPill, StatePill, Warn, inputCls, muted } from './shared';
import type { PlanApi } from './usePlanManager';

/** `from`/`to` (a due date or plan period) mark people who are on leave then, so you see it before assigning. */
export function PersonPicker({ api, ctx, value, onChange, label = 'Person', from, to, strict = false }: { api: PlanApi; ctx: Ctx; value: string; onChange: (id: string) => void; label?: string; from?: string; to?: string; strict?: boolean }) {
  const tag = (p: Ctx['people'][number]) => { const l = from ? leaveIn(ctx, p, from, to ?? from) : []; return l.length ? ` — on leave: ${l.map(leaveText).join(', ')}` : ''; };
  const [adding, setAdding] = useState(false); const [name, setName] = useState('');
  const taskmandu = ctx.people.filter((p) => p.employee_id), outside = ctx.people.filter((p) => !p.employee_id);
  if (adding) return <span className="flex gap-1"><input autoFocus aria-label="Outside person name" className={`${inputCls} w-36`} placeholder="Name (not in Taskmandu)" value={name} onChange={(e) => setName(e.target.value)} />
    <button type="button" className={btnSecondary} onClick={() => {
      const n = name.trim(); if (!n) { setAdding(false); return; }
      const same = ctx.people.find((p) => p.name.trim().toLowerCase() === n.toLowerCase()); let id = same?.id ?? '';
      if (!same) api.update((d) => { id = `c:${d.nid++}`; d.staff.push(blankStaff({ id, name: n })); });
      setAdding(false); setName(''); if (id) onChange(id);
    }}>Add</button></span>;
  return <select aria-label={label} className={inputCls} value={value} onChange={(e) => (e.target.value === '__new' ? setAdding(true) : onChange(e.target.value))}>
    <option value="">Unassigned</option>
    <optgroup label="Taskmandu staff">{taskmandu.map((p) => <option key={p.id} value={p.id}>{p.name}{tag(p)}</option>)}</optgroup>
    {outside.length > 0 && <optgroup label={strict ? 'Not in Taskmandu (cannot be pushed)' : 'Outside (saved here only)'}>{outside.map((p) => <option key={p.id} value={p.id} disabled={strict && p.id !== value}>{p.name}{strict ? ' (not in Taskmandu)' : ''}</option>)}</optgroup>}
    {!strict && <option value="__new">+ Add outside person…</option>}
  </select>;
}

/** One task: title, person, due date, hours as subtasks by phase, and its link to Taskmandu. */
export default function TaskEditor({ api, ctx, task: t, send, busy }: { api: PlanApi; ctx: Ctx; task: Task; send: (ids: number[], update: boolean) => void; busy: boolean }) {
  const { doc } = ctx;
  const edit = (fn: (x: Task, d: typeof doc) => void) => api.update((d) => { const x = findTask(d, t.id); if (x) fn(x, d); });
  const sent = !!t.tmid; const custom = !!t.who && !ctx.people.find((p) => p.id === t.who)?.employee_id;
  const k = t.st;
  const subEdit = (id: number, fn: (s: Task['subs'][number]) => void) => edit((x) => { const s = x.subs.find((y) => y.id === id); if (s) fn(s); });
  // A task that is already in Taskmandu saves its edits there by itself, a moment after you stop typing.
  const sig = JSON.stringify([t.title.trim(), t.desc, t.who, t.due, t.pri, t.subs.map((s) => [s.phase, s.title, s.hrs])]);
  const proj = doc.projects.find((p) => p.id === t.pid);
  const whyNot = !t.title.trim() ? 'Add a title first' : !t.who ? 'Choose an owner first' : custom ? 'This owner is not in Taskmandu' : !t.due ? 'Choose a due date first' : null;
  const last = useRef(sig); const pending = useRef(false); const latest = useRef({ send, id: t.id }); latest.current = { send, id: t.id };
  const [sync, setSync] = useState<'idle' | 'wait' | 'saving' | 'saved'>('idle');
  const syncable = sent && !custom && !!t.title.trim() && !!t.due && !!t.who && !['cancelled', 'archived'].includes(t.st);
  useEffect(() => {
    if (sig === last.current) return;
    if (!syncable) { last.current = sig; return; }
    pending.current = true; setSync('wait');
    const h = setTimeout(async () => { pending.current = false; last.current = sig; setSync('saving'); try { await latest.current.send([latest.current.id], true); } finally { setSync('saved'); } }, 1500);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  useEffect(() => () => { if (pending.current) { pending.current = false; void latest.current.send([latest.current.id], true); } }, []);
  return <div className="mt-2"><TaskForm
    title={t.title} onTitle={(v) => edit((x) => { x.title = v; })} titleHint={sent ? 'Changes save to Taskmandu automatically' : undefined}
    description={t.desc} onDescription={(v) => edit((x) => { x.desc = v; })}
    owner={<PersonPicker api={api} ctx={ctx} value={t.who} onChange={(id) => edit((x) => { x.who = id; })} label="Owner" from={t.due} strict />}
    project={<select aria-label="Project" className={`${inputCls} truncate`} value={t.pid} disabled={sent} title={sent ? 'Taskmandu cannot move a task to another project. Create it in the right project instead.' : 'The project this task belongs to'} onChange={(e) => edit((x) => { x.pid = Number(e.target.value); })}>{doc.projects.some((p) => p.id === t.pid) ? null : <option value={t.pid}>No project</option>}{doc.projects.map((p) => <option key={p.id} value={p.id} disabled={!p.taskmandu_project_id && p.id !== t.pid}>{p.name}{p.taskmandu_project_id ? '' : ' (not linked to Taskmandu)'}</option>)}</select>}
    priority={<select aria-label="Priority" className={inputCls} value={t.pri} onChange={(e) => edit((x) => { x.pri = e.target.value; })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>}
    due={<input type="date" aria-label="Due date" className={inputCls} value={t.due} onChange={(e) => edit((x) => { x.due = e.target.value; })} />}
    notices={(() => { const away = leaveIn(ctx, ctx.people.find((s) => s.id === t.who), t.due); return away.length ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{ctx.people.find((s) => s.id === t.who)?.name} is on leave on the due date: {away.map(leaveText).join(', ')}. Pick another owner or change the due date.</p> : null; })()}
    toolbar={<>
      <StatePill ctx={ctx} t={t} /><SentPill ctx={ctx} t={t} />
      {!sent && <select aria-label="Status" className={inputCls} value={k} onChange={(e) => setState(api, t.id, e.target.value as Task['st'])}>{[['todo', 'To do'], ['progress', 'In progress'], ['done', 'Done'], ['cancelled', 'Cancelled'], ['archived', 'Archived']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
      {(k === 'done' || k === 'archived' || ctx.live[t.tmid ?? '']?.status === 'Completed') && <input type="date" aria-label="Done on" title="Done on" className={inputCls} value={t.doneOn} onChange={(e) => edit((x) => { x.doneOn = e.target.value; })} />}
      <select aria-label="Quick size" title="Fills Build hours from the Hours guide" className={inputCls} value="" onChange={(e) => { const v = doc.sizes[e.target.value]; if (v === undefined) return; edit((x, d) => { let u = x.subs.find((s) => s.phase === 'Build'); if (!u) { u = { id: d.nid++, phase: 'Build', title: 'Build', hrs: 0, act: '' }; x.subs.push(u); } u.hrs = v; }); }}>
        <option value="">Size…</option>{Object.keys(doc.sizes).map((s) => <option key={s}>{s}</option>)}</select>
      <b className="text-sm">{hr(hours(t))} · {money(cost(ctx, t))}</b>
    </>}
    narrow subtaskCols="xl:grid-cols-[120px_1fr_72px_72px_40px]" subtaskHeaders={['Phase', 'Subtask', 'Plan h', 'Actual h', '']}
    onAddSubtask={() => edit((x, d) => { x.subs.push({ id: d.nid++, phase: 'Build', title: '', hrs: 0, act: '' }); })}
    subtaskActions={<button type="button" className="text-sm text-indigo-600" title="Adds planning, requirements, test, QA and rework from the Build hours" onClick={() => edit((x, d) => addStandardPhases(d, x))}>+ Standard phases</button>}
    subtasks={t.subs.map((u) => ({ key: u.id, cells: [
      <select aria-label="Phase" className={`${inputCls} w-full`} value={u.phase} onChange={(e) => subEdit(u.id, (s) => { s.phase = e.target.value; })}>{PHASES.map((p) => <option key={p}>{p}</option>)}</select>,
      <input aria-label="Subtask" className={`${inputCls} w-full`} placeholder="Subtask" value={u.title} onChange={(e) => subEdit(u.id, (s) => { s.title = e.target.value; })} />,
      <NumField className="w-full" aria-label="Planned hours" placeholder="Plan h" step="0.25" value={u.hrs} onCommit={(n) => subEdit(u.id, (s) => { s.hrs = n; })} />,
      <NumField className="w-full" aria-label="Actual hours" step="0.25" placeholder="Actual" value={u.act === '' ? '' : u.act} onCommit={(n) => subEdit(u.id, (s) => { s.act = n || ''; })} />,
      <button type="button" className={`${btnSecondary} !px-0`} aria-label="Remove subtask" onClick={() => edit((x) => { x.subs = x.subs.filter((y) => y.id !== u.id); })}>×</button>,
    ] }))}
    footer={<>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className={muted}>Hours are planned per phase. Plan h drives cost; Actual h tracks what it really took.</span>
        <span className="ml-auto flex flex-wrap gap-2">
          {custom && !sent && <span className={muted}>Outside person: stays here only</span>}
          {sent && !custom && <span className={`text-xs ${sync === 'saved' ? 'text-green-700' : 'text-slate-500'}`} aria-live="polite">{sync === 'wait' ? 'Edited…' : sync === 'saving' ? 'Saving to Taskmandu…' : sync === 'saved' ? 'Saved to Taskmandu ✓' : 'Edits save to Taskmandu automatically'}</span>}
          {whyNot && !sent && <span className="text-xs text-amber-700">Cannot send yet: {whyNot.toLowerCase()}</span>}
          <button type="button" className={sent ? btnSecondary : btnPrimary} disabled={busy || !!whyNot} title={whyNot ?? undefined} onClick={() => send([t.id], sent)}>{sent ? 'Update in Taskmandu' : 'Send to Taskmandu'}</button>
          {!sent && <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { d.tasks = d.tasks.filter((x) => x.id !== t.id); d.plans.forEach((p) => { p.tids = p.tids.filter((i) => i !== t.id); p.base = p.base.filter((i) => i !== t.id); }); })} />}
        </span>
      </div>
      {t.send_error && !sent && <p className="mt-2 text-xs text-red-700">Not sent: {t.send_error}</p>}
      <TaskComments api={api} ctx={ctx} task={t} />
      {sent && ctx.live[t.tmid!]?.url && <p className="mt-2 text-xs text-green-700">In Taskmandu · <a className="underline" href={ctx.live[t.tmid!].url!} target="_blank" rel="noreferrer">Open project</a>{ctx.live[t.tmid!].subtasks ? ` · ${ctx.live[t.tmid!].done} of ${ctx.live[t.tmid!].subtasks} subtasks done` : ''}</p>}
    </>}
  /></div>;
}


/** Comments on the Taskmandu task (read only), newest last, so you see what was said before you change anything. */
function TaskComments({ api, ctx, task: t }: { api: PlanApi; ctx: Ctx; task: Task }) {
  const tmId = t.tmid ?? ctx.matches?.[String(t.id)]?.task_id;
  if (!tmId) return null;
  const projectId = ctx.doc.projects.find((p) => p.id === t.pid)?.taskmandu_project_id;
  const found = api.projects.find((p) => p._id === projectId)?.tasks.find((x) => x._id === tmId);
  const list = [...(found?.comments ?? [])].sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
  const qa = ctx.live[tmId]?.qa;
  const when = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  return <section aria-label={`Comments on ${t.title}`} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
    {qa?.remarks && <div className="mb-3 rounded-md bg-indigo-50 p-2 text-sm ring-1 ring-indigo-200"><p className="text-xs font-semibold text-indigo-800">QA Center{qa.code ? ` · ${qa.code}` : ''}{qa.stage ? ` · ${qa.stage}` : ''}{qa.at ? ` · ${when(qa.at)}` : ''}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-slate-800"><Linkify>{qa.remarks}</Linkify></p></div>}
    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Comments{found ? ` (${list.length})` : ''}</h4>
    {!found ? <p className="mt-1 text-xs text-slate-500">Comments are not loaded for this task yet.</p>
      : !list.length ? <p className="mt-1 text-xs text-slate-500">No comments on this task.</p>
      : <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">{list.map((c) => <li key={c._id} className="rounded-md bg-white p-2 text-sm ring-1 ring-slate-200">
        <p className="text-xs text-slate-500"><b className="text-slate-700">{c.authorName || 'Someone'}</b> · {when(c.createdAt)}</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-800"><Linkify>{c.text}</Linkify></p></li>)}</ul>}
  </section>;
}

/** The standard new-task form, shown in the page itself: the same form as editing, with Add / Discard. */
export function NewTaskForm({ api, ctx, projectName, id, onClose, onDiscard, send, busy, msg, plan, onPlanned }: { api: PlanApi; ctx: Ctx; projectName: string; id: number | null; onClose: () => void; onDiscard?: () => void; send: (ids: number[], update: boolean) => void; busy: boolean; msg?: string | null; plan?: Plan; onPlanned?: (taskId: number) => void }) {
  if (id === null) return null;
  const nt = ctx.doc.tasks.find((x) => x.id === id);
  if (!nt) return null;
  const discard = () => { api.update((d) => { d.tasks = d.tasks.filter((x) => x.id !== id); d.plans.forEach((p) => { p.tids = p.tids.filter((x) => x !== id); }); }); (onDiscard ?? onClose)(); };
  return <section aria-label={`New task in ${projectName}`} className="my-2 w-full rounded-xl border border-indigo-200 bg-white p-3">
    <h3 className="text-sm font-semibold text-slate-900">New task in {projectName}</h3>
    <div className="mt-2"><PasteTasks api={api} ctx={ctx} pid={nt.pid} pick="" into={nt.id} plan={plan} onPlanned={onPlanned} /></div>
    <TaskEditor api={api} ctx={ctx} task={nt} send={send} busy={busy} />
    {msg && <div className="mt-2"><Warn tone="i">{msg}</Warn></div>}
    <div className="mt-3 flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={discard}>Discard</button><button type="button" className={btnPrimary} disabled={!nt.title.trim()} onClick={onClose}>{nt.title.trim() ? 'Add task' : 'Give the task a title'}</button></div>
  </section>;
}

/** Sending tasks to Taskmandu, with the busy flag and result message every task screen shows. */
export function useSend(api: PlanApi) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const send = async (ids: number[], update: boolean) => {
    setBusy(true); setMsg(null);
    try { const r = await api.send(ids, update, (n, total) => setMsg(`Sending to Taskmandu… ${n} of ${total} done`)); const bad = r.filter((x) => !x.ok); const ok = r.length - bad.length; const linked = r.filter((x) => x.ok && x.action === 'linked').length; const off = r.filter((x) => x.ok && x.action === 'created' && x.status && x.status !== 'Assigned');
      const kept = r.flatMap((x) => x.kept ?? []);
      setMsg(`${ok} task${ok === 1 ? '' : 's'} ${update ? 'updated' : 'sent'} to Taskmandu${linked ? ` (${linked} already existed there, so they were linked and not created again)` : ''}${off.length ? ` (${off.length} came back from Taskmandu as ${[...new Set(off.map((x) => x.status))].join('/')} instead of Assigned, so something on the Taskmandu side changed it)` : ''}${bad.length ? `. ${bad.length} not sent: ${bad.map((b) => b.error).filter(Boolean).slice(0, 3).join(' ')}` : '.'}${kept.length ? ` Kept in Taskmandu because they are completed or have comments: ${kept.join(', ')}.` : ''}`); }
    catch (e: any) { setMsg(e?.response?.data?.message || e?.message || 'Could not reach Taskmandu.'); } finally { setBusy(false); }
  };
  return { send, busy, msg };
}

/** Finds the business for a Taskmandu project in the workspace, adding it the first time it is used. */
function ensureProject(d: Doc, tm: { _id: string; name: string }): number {
  const have = d.projects.find((p) => p.taskmandu_project_id === tm._id); if (have) return have.id;
  const id = d.nid++; d.projects.push({ id, taskmandu_project_id: tm._id, name: tm.name, to: 'Management', sum: '', terms: '', budget: 0, svc: '', rev: 0, exp: 0, month: '', days: 0, kind: 'internal' }); return id;
}

/** The task form's subtask rows for a parsed note task: a "Phase: step" prefix picks the phase, and the Hours total is split evenly. */
export function noteSubs(tk: { subtasks: { title: string }[]; estimate_hours: number | string }, subHours?: (number | null)[]): { phase: string; title: string; hrs: number; act: '' }[] {
  const total = Number(tk.estimate_hours) || 0; const rows = tk.subtasks; const per = rows.length ? Math.round((total / rows.length) * 4) / 4 : total;
  if (!rows.length) return [{ phase: 'Build', title: '', hrs: total, act: '' }];
  const given = subHours && subHours.length === rows.length && subHours.every((h) => h !== null);
  return rows.map((sb, k) => { const m = sb.title.match(/^(Planning|Requirements|Build|Test|QA|Rework)\s*:\s*(.*)$/i); const phase = m ? (PHASES.find((x) => x.toLowerCase() === m[1].toLowerCase()) ?? 'Build') : 'Build'; return { phase, title: m ? m[2] : sb.title, hrs: given ? (subHours![k] as number) : (subHours?.[k] ?? per), act: '' as const }; });
}

/** Paste tasks written in the template format (e.g. by an AI chatbot): each TASK block becomes a task in the chosen business. */
export function PasteTasks({ api, ctx, pid, pick, plan, onPlanned, into }: { api: PlanApi; ctx: Ctx; pid?: number; pick: string; plan?: Plan; onPlanned?: (taskId: number) => void; into?: number }) {
  const [open, setOpen] = useState(false); const [text, setText] = useState(TASK_NOTE_TEMPLATE); const [notes, setNotes] = useState<string[]>([]); const [copied, setCopied] = useState(false);
  const untouched = text.trim() === TASK_NOTE_TEMPLATE.trim();
  const fill = () => {
    const staff = ctx.people.map((p) => ({ employeeId: p.employee_id ?? p.id, name: p.name })) as any[];
    const projs = [...ctx.doc.projects.map((p) => ({ _id: `doc:${p.id}`, name: p.name })), ...api.projects.filter((p) => !ctx.doc.projects.some((x) => x.taskmandu_project_id === p._id)).map((p) => ({ _id: p._id, name: p.name }))] as any[];
    const r = parseTaskNote(text, staff, projs); const out = [...r.warnings]; const made: number[] = [];
    api.update((d) => {
      const fallback = pid ?? (pick.startsWith('tm:') ? (() => { const tm = api.projects.find((p) => p._id === pick.slice(3)); return tm ? ensureProject(d, tm) : undefined; })() : pick ? Number(pick) : undefined);
      r.tickets.forEach((tk, i) => {
        let target: number | undefined;
        if (tk.projectId.startsWith('doc:')) target = Number(tk.projectId.slice(4));
        else if (tk.projectId) { const tm = api.projects.find((p) => p._id === tk.projectId); if (tm) target = ensureProject(d, tm); }
        target ??= fallback;
        if (!target) { out.push(`Task ${i + 1} (${tk.title.slice(0, 40)}): no business, so it was skipped. Choose a business first or name the project in the note.`); return; }
        const who = ctx.people.find((p) => (p.employee_id ?? p.id) === tk.assigneeId)?.id ?? '';
        // Inside an open new-task form, the first TASK block fills that form; any others become extra tasks.
        const draft = i === 0 && into !== undefined ? d.tasks.find((x) => x.id === into) : undefined;
        const t = draft ?? newTask(d, target, who); if (draft && who) t.who = who; t.title = tk.title; t.desc = tk.description; t.pri = (tk.priority === 'Critical' ? 'Critical' : tk.priority) as Task['pri'];
        if (tk.dueDate) t.due = tk.dueDate; if (plan && (t.due < plan.start || t.due > plan.end)) t.due = plan.end;
        t.subs = noteSubs(tk, r.subHours[i]).map((x) => ({ id: d.nid++, ...x }));
        if (!draft) { d.tasks.push(t); made.push(t.id); }
      });
    });
    made.forEach((id) => onPlanned?.(id));
    const filled = into !== undefined && r.tickets.length > 0;
    if (made.length || filled) out.unshift(`${filled ? 'This form was filled from the note' : ''}${filled && made.length ? ', and ' : ''}${made.length ? `${made.length} more task${made.length === 1 ? '' : 's'} added` : ''}. Check ${made.length ? 'each one' : 'it'} before sending.`);
    setNotes(out); if ((made.length || (into !== undefined && r.tickets.length > 0)) && out.length === 1) setOpen(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(TASK_NOTE_TEMPLATE); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* copy by hand */ } };
  return <div className="w-full">
    <button type="button" className={btnSecondary} aria-expanded={open} onClick={() => setOpen(!open)}>Paste note</button>
    {notes.length > 0 && !open && <p className="mt-1 text-xs text-emerald-700">{notes[0]}</p>}
    {open && <div className="mt-2 space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
      <p className="text-xs text-slate-600">Copy the template, give it to an AI chatbot with your idea or notes, then paste its answer here. Each “TASK” block becomes a task{pid === undefined ? ' (in the business you chose above, unless the note names a project)' : ''}.</p>
      <textarea aria-label="Paste note" className={`${inputCls} min-h-56 w-full font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => { if (untouched) e.currentTarget.select(); }} />
      <div className="flex flex-wrap gap-2"><button type="button" className={btnPrimary} disabled={!text.trim() || untouched} onClick={fill}>Add the tasks</button><button type="button" className={btnSecondary} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy template'}</button><button type="button" className={btnSecondary} onClick={() => { setText(''); setNotes([]); }}>Clear</button></div>
      {notes.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">{notes.map((w) => <li key={w}>{w}</li>)}</ul>}
    </div>}
  </div>;
}

/**
 * "+ Add task", which opens the standard task form in place. With `pid` it adds to that business; without it you choose one first.
 * With `plan`, the new task goes straight into that weekly plan.
 */
export function AddTask({ api, ctx, pid, plan, onPlanned, onDraft }: { api: PlanApi; ctx: Ctx; pid?: number; plan?: Plan; onPlanned?: (taskId: number) => void; onDraft?: (taskId: number, open: boolean) => void }) {
  const [pick, setPick] = useState(''); const [adding, setAdding] = useState<{ task: number; pid: number } | null>(null);
  const { send, busy, msg } = useSend(api);
  const fresh = api.projects.filter((p) => !ctx.doc.projects.some((x) => x.taskmandu_project_id === p._id));
  // Leaving the page with an untitled new task throws it away instead of leaving a blank one behind.
  const draft = useRef<number | null>(null); const latest = useRef({ api, ctx, onPlanned, onDraft }); latest.current = { api, ctx, onPlanned, onDraft };
  useEffect(() => () => {
    const id = draft.current; if (id === null) return; const now = latest.current;
    // A titled task is kept (and added to the week it was being written for), an untitled one thrown away.
    if (now.ctx.doc.tasks.find((t) => t.id === id)?.title.trim()) now.onPlanned?.(id); else now.api.update((d) => { d.tasks = d.tasks.filter((t) => t.id !== id); });
    now.onDraft?.(id, false);
  }, []);
  const finish = () => { if (adding) onDraft?.(adding.task, false); draft.current = null; setAdding(null); setPick(''); };
  const start = () => {
    const made: { v?: { task: number; pid: number } } = {};
    api.update((d) => {
      let target = pid;
      if (target === undefined) { if (pick.startsWith('tm:')) { const tm = api.projects.find((p) => p._id === pick.slice(3)); if (tm) target = ensureProject(d, tm); } else target = Number(pick); }
      if (!target) return;
      const t = newTask(d, target); if (plan && (t.due < plan.start || t.due > plan.end)) t.due = plan.end;
      d.tasks.push(t); made.v = { task: t.id, pid: target };
    });
    if (made.v) { draft.current = made.v.task; onDraft?.(made.v.task, true); setAdding(made.v); }
  };
  if (adding) return <NewTaskForm api={api} ctx={ctx} projectName={ctx.doc.projects.find((p) => p.id === adding.pid)?.name ?? 'this business'} id={adding.task} send={send} busy={busy} msg={msg} plan={plan} onPlanned={onPlanned}
    onClose={() => { if (ctx.doc.tasks.some((t) => t.id === adding.task)) onPlanned?.(adding.task); finish(); }} onDiscard={finish} />;
  return <div className="flex flex-wrap items-center gap-2">
    {pid === undefined && <select aria-label="Business for the new task" className={`${inputCls} w-64`} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a business…</option>
      {ctx.doc.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      {fresh.length > 0 && <optgroup label="More from Taskmandu">{fresh.map((p) => <option key={p._id} value={`tm:${p._id}`}>{p.name}</option>)}</optgroup>}</select>}
    <button type="button" className={btnPrimary} disabled={pid === undefined && !pick} onClick={start}>+ Add task</button>
  </div>;
}
