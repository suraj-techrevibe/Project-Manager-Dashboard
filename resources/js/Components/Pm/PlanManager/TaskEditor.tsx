import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { PHASES, PRIORITIES, blankStaff, cost, hours, hr, money, type Ctx, type Task } from '../../../lib/pmPlan';
import { addStandardPhases, findTask, setState } from './actions';
import { ConfirmButton, NumField, SentPill, StatePill, inputCls, muted } from './shared';
import type { PlanApi } from './usePlanManager';

export function PersonPicker({ api, ctx, value, onChange, label = 'Person' }: { api: PlanApi; ctx: Ctx; value: string; onChange: (id: string) => void; label?: string }) {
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
    <optgroup label="Taskmandu staff">{taskmandu.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
    {outside.length > 0 && <optgroup label="Outside (saved here only)">{outside.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
    <option value="__new">+ Add outside person…</option>
  </select>;
}

/** One task: title, person, due date, hours as subtasks by phase, and its link to Taskmandu. */
export default function TaskEditor({ api, ctx, task: t, send, busy }: { api: PlanApi; ctx: Ctx; task: Task; send: (ids: number[], update: boolean) => void; busy: boolean }) {
  const { doc } = ctx;
  const edit = (fn: (x: Task, d: typeof doc) => void) => api.update((d) => { const x = findTask(d, t.id); if (x) fn(x, d); });
  const sent = !!t.tmid; const custom = !!t.who && !ctx.people.find((p) => p.id === t.who)?.employee_id;
  const k = t.st;
  return <div className="mt-2 rounded-lg border border-slate-200 p-3">
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label="Task title" className={`${inputCls} min-w-[200px] flex-1 font-medium`} placeholder="Task title" value={t.title} disabled={sent} title={sent ? 'Already in Taskmandu, so the title is fixed. Change it in Taskmandu.' : undefined} onChange={(e) => edit((x) => { x.title = e.target.value; })} />
      <PersonPicker api={api} ctx={ctx} value={t.who} onChange={(id) => edit((x) => { x.who = id; })} />
      <input type="date" aria-label="Due date" className={inputCls} value={t.due} onChange={(e) => edit((x) => { x.due = e.target.value; })} />
      <select aria-label="Priority" className={inputCls} value={t.pri} onChange={(e) => edit((x) => { x.pri = e.target.value; })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
      <StatePill ctx={ctx} t={t} /><SentPill ctx={ctx} t={t} />
      {!sent && <select aria-label="Status" className={inputCls} value={k} onChange={(e) => setState(api, t.id, e.target.value as Task['st'])}>{[['todo', 'To do'], ['progress', 'In progress'], ['done', 'Done'], ['cancelled', 'Cancelled'], ['archived', 'Archived']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
      {(k === 'done' || k === 'archived' || ctx.live[t.tmid ?? '']?.status === 'Completed') && <input type="date" aria-label="Done on" title="Done on" className={inputCls} value={t.doneOn} onChange={(e) => edit((x) => { x.doneOn = e.target.value; })} />}
      <select aria-label="Quick size" title="Fills Build hours from the Hours guide" className={inputCls} value="" onChange={(e) => { const v = doc.sizes[e.target.value]; if (v === undefined) return; edit((x, d) => { let u = x.subs.find((s) => s.phase === 'Build'); if (!u) { u = { id: d.nid++, phase: 'Build', title: 'Build', hrs: 0, act: '' }; x.subs.push(u); } u.hrs = v; }); }}>
        <option value="">Size…</option>{Object.keys(doc.sizes).map((s) => <option key={s}>{s}</option>)}</select>
      <b className="text-sm">{hr(hours(t))} · {money(cost(ctx, t))}</b>
    </div>
    <textarea aria-label="Description" className={`${inputCls} mt-2 w-full`} rows={2} placeholder="Description: what needs to be done, and what done looks like?" value={t.desc} onChange={(e) => edit((x) => { x.desc = e.target.value; })} />
    <div className="mt-2 overflow-x-auto"><div className="min-w-[620px]">
      <div className="grid grid-cols-[130px_1fr_80px_80px_40px] gap-2 text-xs text-slate-500"><span>Phase</span><span>Subtask</span><span>Plan h</span><span>Actual h</span><span /></div>
      {t.subs.map((u) => <div key={u.id} className="mt-1.5 grid grid-cols-[130px_1fr_80px_80px_40px] gap-2">
        <select aria-label="Phase" className={inputCls} value={u.phase} onChange={(e) => edit((x) => { const s = x.subs.find((y) => y.id === u.id); if (s) s.phase = e.target.value; })}>{PHASES.map((p) => <option key={p}>{p}</option>)}</select>
        <input aria-label="Subtask" className={inputCls} placeholder="Subtask" value={u.title} onChange={(e) => edit((x) => { const s = x.subs.find((y) => y.id === u.id); if (s) s.title = e.target.value; })} />
        <NumField aria-label="Planned hours" step="0.25" value={u.hrs} onCommit={(n) => edit((x) => { const s = x.subs.find((y) => y.id === u.id); if (s) s.hrs = n; })} />
        <NumField aria-label="Actual hours" step="0.25" placeholder="Actual" value={u.act === '' ? '' : u.act} onCommit={(n) => edit((x) => { const s = x.subs.find((y) => y.id === u.id); if (s) s.act = n || ''; })} />
        <button type="button" className={`${btnSecondary} !px-0`} aria-label="Remove subtask" onClick={() => edit((x) => { x.subs = x.subs.filter((y) => y.id !== u.id); })}>×</button>
      </div>)}
    </div></div>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={btnSecondary} onClick={() => edit((x, d) => { x.subs.push({ id: d.nid++, phase: 'Build', title: '', hrs: 0, act: '' }); })}>+ Subtask</button>
      <button type="button" className={btnSecondary} onClick={() => edit((x, d) => addStandardPhases(d, x))}>+ Standard phases</button>
      <span className={muted}>Standard phases adds planning, requirements, test, QA and rework from the Build hours.</span>
      <span className="ml-auto flex flex-wrap gap-2">
        {custom && !sent && <span className={muted}>Outside person: stays here only</span>}
        {t.imported ? <span className="text-xs text-slate-500">Existing Taskmandu task. Edit it in Taskmandu; hours here are for planning and cost only.</span> : !custom && <button type="button" className={sent ? btnSecondary : btnPrimary} disabled={busy} onClick={() => send([t.id], sent)}>{sent ? 'Update in Taskmandu' : 'Send to Taskmandu'}</button>}
        {!sent && <ConfirmButton label="Delete" onConfirm={() => api.update((d) => { d.tasks = d.tasks.filter((x) => x.id !== t.id); d.plans.forEach((p) => { p.tids = p.tids.filter((i) => i !== t.id); p.base = p.base.filter((i) => i !== t.id); }); })} />}
      </span>
    </div>
    {t.send_error && !sent && <p className="mt-2 text-xs text-red-700">Not sent: {t.send_error}</p>}
    {sent && ctx.live[t.tmid!]?.url && <p className="mt-2 text-xs text-green-700">In Taskmandu · <a className="underline" href={ctx.live[t.tmid!].url!} target="_blank" rel="noreferrer">Open project</a>{ctx.live[t.tmid!].subtasks ? ` · ${ctx.live[t.tmid!].done} of ${ctx.live[t.tmid!].subtasks} subtasks done` : ''}</p>}
  </div>;
}
