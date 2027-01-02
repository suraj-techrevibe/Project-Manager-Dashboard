import { useEffect, useMemo, useRef, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import { PasteNote, TaskComposerModal } from './TaskComposer';
import { taskInputCls } from './TaskForm';
import { blankSubtask } from '../../lib/briefHeuristics';
import type { Employee, PmAllocation, PmFit, PmFreePerson, PmIntake, PmMove, PmRoom, PmRoomItem, Project } from '../../types/pm';
import { btnPrimary, btnSecondary } from './ui/kit';
import TaskForm from './TaskForm';

type Sub = { uid: number; title: string; person_id: string; name: string; due: string };
type Row = { subs: Sub[]; key: number; task: string; description: string; priority: 'low' | 'medium' | 'high' | 'critical'; due: string; hours: number; week: string; person_id: string; name: string; custom?: boolean };
export type Draft = { title: string; description: string; priority: 'low' | 'medium' | 'high' | 'critical'; due: string; source: PmIntake['source_type']; client_name: string; linked_project_id: string; project_to_create: string };
export const blankDraft = (): Draft => ({ title: '', description: '', priority: 'medium', due: '', source: 'boss', client_name: '', linked_project_id: '', project_to_create: '' });

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function weekStart(offset: number): string {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (d.getDay() === 6 ? 1 : -d.getDay()) + offset * 7);
  return iso(d);
}
const h = (n: number) => `${Math.round(n * 10) / 10}h`;
const money = (n: number) => `NPR ${Math.round(n).toLocaleString('en-US')}`;
const box = taskInputCls; // same controls as every other create-task form
const label = 'block text-xs font-semibold text-slate-700';

/** Work of one overloaded person. Each task gets one choice: keep it, push it to next week, or give it to someone with room. */
function RoomList({ intakeId, week, personId, personName, moves, onStage }: { intakeId: number; week: string; personId: string; personName: string; moves: PmMove[]; onStage: (m: PmMove) => void }) {
  const [room, setRoom] = useState<PmRoom | null>(null);
  const key = JSON.stringify(moves);
  useEffect(() => {
    let live = true;
    pmApi.intakeRoom(intakeId, { week, person_id: personId, staged_moves: moves }).then((r) => live && setRoom(r.data)).catch(() => live && setRoom(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeId, week, personId, key]);
  if (!room) return <p className="text-xs text-slate-500">Loading {personName}'s tasks…</p>;
  const stage = (it: PmRoomItem, patch: Partial<PmMove>) => onStage({ week, source: it.source as PmMove['source'], item_id: it.id, title: it.title, action: 'move', from_id: personId, from_name: personName, ...patch });
  return (
    <div className="space-y-1">
      {room.items.length === 0 && <p className="text-xs text-slate-500">No other tasks this week.</p>}
      {room.items.map((it) => (
        <div key={it.source + it.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-sm">
          <div className="min-w-48 flex-1"><b>{it.title}</b><div className="text-xs text-slate-500">{it.project_name ?? 'Weekly plan'} · {h(it.hours)}{it.assumed ? ' (guess)' : ''} · {it.priority ?? 'no priority'}{it.due ? ` · due ${it.due}` : ''}</div></div>
          {it.locked ? <span className="text-xs text-slate-400">{it.locked}</span> : (
            <select aria-label={`What to do with ${it.title}`} className={box} value="keep" onChange={(e) => {
              if (e.target.value === 'defer') stage(it, { action: 'defer', new_due: room.new_due });
              else if (e.target.value.startsWith('to:')) { const t = room.targets.find((x) => x.id === e.target.value.slice(3)); if (t) stage(it, { action: 'move', to_id: t.id, to_name: t.name }); }
            }}>
              <option value="keep">Keep with {personName}</option>
              <option value="defer" disabled={!it.can_defer}>{it.can_defer ? 'Push to next week' : 'Push to next week (already started)'}</option>
              {room.targets.map((t) => { const usable = it.source === 'plan' || t.taskmandu; const ok = t.free >= it.hours; return <option key={t.id} value={`to:${t.id}`} disabled={!usable}>{!usable ? `Give to ${t.name} (not in Taskmandu)` : ok ? `Give to ${t.name} (${h(t.free)} free)` : `Give to ${t.name} (over by ${h(it.hours - Math.max(0, t.free))})`}</option>; })}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}

export default function RequestFlow({ intake: initial, projects, prefillDraft, onSaved, onClose }: { intake: PmIntake | null; projects: Project[]; prefillDraft?: Draft; onSaved: (i: PmIntake) => void; onClose: () => void }) {
  const thisWeek = weekStart(0), nextWeek = weekStart(1);
  const [intake, setIntake] = useState<PmIntake | null>(initial);
  const approved = intake?.status === 'approved';
  const [draft, setDraft] = useState<Draft>(() => prefillDraft ?? (initial ? { title: initial.title, description: initial.description ?? '', priority: initial.priority, due: initial.requested_due_at ?? '', source: initial.source_type, client_name: initial.client_name ?? '', linked_project_id: initial.linked_project_id ?? '', project_to_create: initial.project_to_create ?? '' } : blankDraft()));
  const keyN = useRef(1);
  const [rows, setRows] = useState<Row[]>(() => {
    const a = initial?.allocations ?? [];
    return a.length ? a.map((x) => ({ key: keyN.current++, task: x.task ?? '', description: x.description ?? '', priority: x.priority ?? 'medium', due: x.due ?? '', hours: x.hours, week: x.week, person_id: x.person_id === 'unassigned' ? '' : x.person_id, name: x.name, custom: x.person_id.startsWith('name:'), subs: (x.subtasks ?? []).map((u) => ({ uid: keyN.current++, title: u.title, person_id: u.person_id ?? '', name: u.name ?? '', due: u.due ?? '' })) })) : [{ subs: [], key: keyN.current++, task: '', description: '', priority: 'medium', due: '', hours: 0, week: thisWeek, person_id: '', name: '' }];
  });
  const [moves, setMoves] = useState<PmMove[]>(initial?.staged_moves ?? []);
  const [free, setFree] = useState<Record<string, PmFreePerson[]>>({});
  const [fit, setFit] = useState<PmFit | null>(null);
  const [roomFor, setRoomFor] = useState<{ week: string; person_id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [needConfirm, setNeedConfirm] = useState<PmMove[] | null>(null);
  const [tick, setTick] = useState(false);
  const [saved, setSaved] = useState<'' | 'saving' | 'saved'>('');
  const [composing, setComposing] = useState(false);
  const creating = useRef(false);

  const movesKey = JSON.stringify(moves);
  useEffect(() => {
    let live = true;
    Promise.all([thisWeek, nextWeek].map((w) => pmApi.intakeFree({ week: w, intake_id: intake?.id ?? null, staged_moves: moves }).then((r) => [w, r.data.people] as const)))
      .then((all) => live && setFree(Object.fromEntries(all))).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intake?.id, movesKey]);

  const worked = rows.filter((r) => r.hours > 0);
  const allocations: PmAllocation[] = useMemo(() => worked.map((r) => ({ week: r.week, person_id: r.person_id || 'unassigned', name: r.person_id ? r.name : '', hours: r.hours, task: r.task.trim() || undefined, description: r.description.trim() || undefined, priority: r.priority, due: r.due || undefined, ...(r.subs.some((u) => u.title.trim()) ? { subtasks: r.subs.filter((u) => u.title.trim()).map((u) => ({ title: u.title.trim(), person_id: u.person_id || undefined, name: u.person_id ? u.name : undefined, due: u.due || undefined })) } : {}) })), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = worked.reduce((a, r) => a + r.hours, 0);
  const project = projects.find((p) => p._id === draft.linked_project_id);
  const fields = () => ({ title: draft.title.trim(), description: draft.description.trim() || null, priority: draft.priority, requested_due_at: draft.due || null, source_type: draft.source, source_name: draft.source === 'client' ? (draft.client_name.trim() || null) : null, client_name: draft.source === 'client' ? (draft.client_name.trim() || null) : null, linked_project_id: project?._id ?? null, linked_project_name: project?.name ?? null, project_to_create: project ? null : (draft.project_to_create.trim() || null) });
  const ready = draft.title.trim() !== '';
  const hasProject = !!project || draft.project_to_create.trim() !== '';
  const fail = (e: unknown, fallback: string) => { const r = (e as { response?: { data?: { message?: string } } }).response?.data?.message; setErr(r ?? fallback); };

  // Draft autosave. Capture the request as soon as it has a title; project selection and estimation can happen later.
  const payload = JSON.stringify([fields(), total, allocations, moves]);
  useEffect(() => {
    if (approved || ok || !ready) return;
    const t = setTimeout(async () => {
      try {
        setSaved('saving');
        if (!intake) {
          if (creating.current) return;
          creating.current = true;
          const r = await pmApi.createIntake({ kind: 'request', ...fields(), estimate_hours: total > 0 ? total : null, allocations, staged_moves: moves });
          setIntake(r.data.intake); onSaved(r.data.intake);
        } else {
          const r = await pmApi.updateIntake(intake.id, { ...fields(), estimate_hours: total || null, allocations, staged_moves: moves });
          onSaved(r.data.intake);
        }
        setSaved('saved'); setErr(null);
      } catch (e) { setSaved(''); fail(e, 'Could not save the draft.'); } finally { creating.current = false; }
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, intake?.id, approved, ok]);

  useEffect(() => {
    if (!intake || approved) return;
    const t = setTimeout(() => { pmApi.fitIntake(intake.id, { estimate_hours: total, allocations, staged_moves: moves }).then((r) => setFit(r.data.fit)).catch(() => setFit(null)); }, 1100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intake?.id, payload]);

  /** Free hours of a person in a week after the other tasks on this page. */
  const remaining = (id: string, week: string, exceptKey: number) => {
    const base = free[week]?.find((p) => p.id === id)?.free ?? 0;
    return base - rows.filter((r) => r.key !== exceptKey && r.person_id === id && r.week === week).reduce((a, r) => a + r.hours, 0);
  };
  const candidates = (r: Row) => [...(free[r.week] ?? [])].map((p) => ({ ...p, rem: remaining(p.id, r.week, r.key) })).sort((a, b) => b.rem - a.rem);
  const patch = (key: number, p: Partial<Row>) => setRows((c) => c.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const patchSub = (key: number, uid: number, p: Partial<Sub>) => setRows((c) => c.map((r) => (r.key === key ? { ...r, subs: r.subs.map((u) => (u.uid === uid ? { ...u, ...p } : u)) } : r)));
  const people = [...new Map(Object.values(free).flat().map((p) => [p.id, p])).values()];

  function autoAssign() {
    setRows((cur) => {
      const next = cur.map((r) => ({ ...r }));
      for (const r of next) {
        if (r.hours <= 0 || r.person_id) continue;
        const used = (id: string) => next.filter((x) => x !== r && x.person_id === id && x.week === r.week).reduce((a, x) => a + x.hours, 0);
        const best = [...(free[r.week] ?? [])].map((p) => ({ p, rem: p.free - used(p.id) })).filter((x) => x.rem >= r.hours).sort((a, b) => b.rem - a.rem)[0];
        if (best) { r.person_id = best.p.id; r.name = best.p.name; r.custom = false; }
      }
      return next;
    });
  }

  const unassigned = worked.filter((r) => !r.person_id);
  const stageMove = (m: PmMove) => setMoves((cur) => [...cur.filter((x) => !(x.source === m.source && x.item_id === m.item_id)), m]);
  const remoteMoves = moves.filter((m) => m.source === 'taskmandu');
  const overRows = worked.filter((r) => r.person_id && !r.person_id.startsWith('name:') && remaining(r.person_id, r.week, r.key) < r.hours);
  const canApprove = !!intake && ready && hasProject && total > 0 && unassigned.length === 0 && !!fit?.ok && (remoteMoves.length === 0 || tick);

  async function approve(confirmed: boolean) {
    if (!intake) return;
    setBusy(true); setErr(null);
    try {
      const r = await pmApi.updateIntake(intake.id, { ...fields(), estimate_hours: total, allocations, staged_moves: moves, status: 'approved', ...(confirmed ? { confirm_taskmandu: true } : {}) });
      setIntake(r.data.intake); onSaved(r.data.intake); setMoves([]); setNeedConfirm(null); setOk(true);
    } catch (e) {
      const d = (e as { response?: { data?: { needs_confirmation?: boolean; changes?: PmMove[] } } }).response?.data;
      if (d?.needs_confirmation) setNeedConfirm(d.changes ?? []); else fail(e, 'Could not approve.');
    } finally { setBusy(false); }
  }
  async function setStatus(status: 'deferred' | 'rejected') {
    if (!intake) return;
    try { const r = await pmApi.updateIntake(intake.id, { status }); onSaved(r.data.intake); onClose(); } catch (e) { fail(e, 'Could not change the status.'); }
  }

  const roomCandidates = roomFor ? (free[roomFor.week] ?? []) : [];
  const roomName = roomCandidates.find((p) => p.id === roomFor?.person_id)?.name ?? '';

  if (approved || ok) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between"><h3 className="text-base font-semibold">{intake?.title}</h3><button type="button" className="text-sm text-slate-500" onClick={onClose}>← Back to requests</button></div>
        <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><b>Approved.</b> The hours are reserved, so everyone's free hours already show them.
          <ul className="mt-2 space-y-0.5">{(intake?.allocations ?? []).map((a, i) => <li key={i}>{a.task || 'Work'}: {a.name} · {h(a.hours)} · week of {a.week}</li>)}</ul>
          {(intake?.task_links?.length ?? 0) > 0 && <div className="mt-2"><b>In Taskmandu ({intake?.task_links?.length})</b><ul className="mt-0.5 space-y-0.5">{intake?.task_links?.map((l) => <li key={l.id}>{l.title} · {l.status ?? 'Assigned'}{l.url ? <> · <a className="underline" href={l.url} target="_blank" rel="noreferrer">open</a></> : null}</li>)}</ul></div>}
          {composing && intake && <TaskComposerModal heading={`Create tasks for “${intake.title}”`} intakeId={intake.id}
            lockedProject={intake.linked_project_id ? { id: intake.linked_project_id, name: intake.linked_project_name ?? '' } : undefined}
            initial={(intake.allocations ?? []).filter((a) => a.person_id !== 'unassigned').map((a) => {
              const friday = new Date(`${a.week}T12:00:00`); friday.setDate(friday.getDate() + 5);
              const due = intake.requested_due_at && intake.requested_due_at < iso(friday) ? intake.requested_due_at : iso(friday);
              const emp = Object.values(free).flat().find((p) => p.id === a.person_id)?.employee_id ?? '';
              return { title: a.task || intake.title, description: a.description || intake.description || '', estimate_hours: a.hours, priority: ({ low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' } as const)[a.priority ?? intake.priority], assigneeId: emp, dueDate: a.due || due,
                subtasks: (a.subtasks ?? []).map((u) => blankSubtask({ title: u.title, assigneeId: Object.values(free).flat().find((p) => p.id === u.person_id)?.employee_id ?? emp, dueDate: u.due || a.due || due })),
                ...(intake.linked_project_id ? {} : { projectName: intake.project_to_create ?? '', projectNeedsConfirmation: true, projectConfirmed: Boolean(intake.project_to_create) }) };
            })}
            onClose={() => setComposing(false)}
            onCreated={() => { void pmApi.intakes('request').then((r) => { const fresh = r.data.intakes.find((x) => x.id === intake.id); if (fresh) { setIntake(fresh); onSaved(fresh); } }).catch(() => undefined); }} />}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => setComposing(true)}>Create the tasks in Taskmandu</button>
            <button type="button" className={btnSecondary} onClick={onClose}>Back to requests</button>
          </div></div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{intake ? 'Request' : 'New request'}</h3>
        <div className="flex items-center gap-3 text-xs text-slate-500">{saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'Draft saved' : ''}<button type="button" className="text-sm text-slate-500 hover:text-slate-800" onClick={onClose}>← Back to requests</button></div>
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <label className={`${label} sm:col-span-2`}>Request<input className={`${box} mt-1 w-full font-normal`} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Booking page for the website" /></label>
        <label className={label}>Project (optional while capturing)
          <select className={`${box} mt-1 w-full font-normal`} value={draft.linked_project_id} onChange={(e) => setDraft({ ...draft, linked_project_id: e.target.value })}><option value="">New project (not in Taskmandu yet)</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></label>
        {!draft.linked_project_id ? <label className={label}>New project name (optional)<input className={`${box} mt-1 w-full font-normal`} value={draft.project_to_create} onChange={(e) => setDraft({ ...draft, project_to_create: e.target.value })} /></label> : <span />}
        <label className={label}>From<select className={`${box} mt-1 w-full font-normal`} value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value as Draft['source'] })}><option value="boss">Boss</option><option value="client">Client</option><option value="team">My team</option><option value="self">Me</option><option value="other">Other</option></select></label>
        {draft.source === 'client' && <label className={label}>Client name<input className={`${box} mt-1 w-full font-normal`} value={draft.client_name} onChange={(e) => setDraft({ ...draft, client_name: e.target.value })} placeholder="Client or organisation" /></label>}
        <label className={label}>Priority<select className={`${box} mt-1 w-full font-normal`} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Draft['priority'] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label>
        <label className={label}>Wanted by<input type="date" className={`${box} mt-1 w-full font-normal`} value={draft.due} onChange={(e) => setDraft({ ...draft, due: e.target.value })} /></label>
        <label className={`${label} sm:col-span-4`}>Details (optional)<textarea rows={3} className={`${box} mt-1 w-full font-normal`} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What is wanted and why. Paste or drop screenshots here." /></label>
      </div>

      <h4 className="mt-5 text-sm font-semibold text-slate-900">Tasks</h4>
      <p className="text-xs text-slate-500">Write the tasks and their hours, then pick who does each one. Only people with enough free time are offered.</p>
      <div className="mt-2"><PasteNote employees={people.map((p) => ({ employeeId: p.id, name: p.name })) as Employee[]} projects={[]} fallbackDue={draft.due} hint="Tasks are added to this request; nothing goes to Taskmandu yet."
        onFill={(list) => setRows((cur) => [...cur.filter((r) => r.task.trim() || r.description.trim()), ...list.map((t): Row => {
          const who = people.find((p) => p.id === t.assigneeId);
          const pri = (t.priority || 'Medium').toLowerCase() as Row['priority'];
          return { key: keyN.current++, task: t.title, description: t.description, priority: ['low', 'medium', 'high', 'critical'].includes(pri) ? pri : 'medium', due: t.dueDate || draft.due, hours: Number(t.estimate_hours) || 0, week: cur[cur.length - 1]?.week ?? thisWeek, person_id: who?.id ?? '', name: who?.name ?? '',
            subs: t.subtasks.map((u) => { const sp = people.find((p) => p.id === u.assigneeId); return { uid: keyN.current++, title: u.title, person_id: sp?.id ?? who?.id ?? '', name: sp?.name ?? who?.name ?? '', due: u.dueDate || t.dueDate || draft.due }; }) };
        })])} /></div>
      <div className="mt-2 space-y-2">
        {rows.map((r, i) => {
          const cands = candidates(r);
          const anyRoom = r.hours > 0 && cands.some((c) => c.rem >= r.hours);
          const rem = r.person_id && !r.person_id.startsWith('name:') ? remaining(r.person_id, r.week, r.key) - r.hours : null;
          return (
            <div key={r.key} className={r.hours > 0 && !r.person_id && !anyRoom ? 'rounded-xl ring-2 ring-amber-300' : ''}>
              <TaskForm
                index={i}
                title={r.task} onTitle={(v) => patch(r.key, { task: v })}
                onRemove={() => setRows((c) => (c.length > 1 ? c.filter((x) => x.key !== r.key) : [{ ...r, task: '', description: '', hours: 0, person_id: '', name: '', subs: [] }]))}
                description={r.description} onDescription={(v) => patch(r.key, { description: v })}
                owner={<div className="flex gap-1">
                  <select aria-label="Assign to" className={`${box} min-w-0 flex-1`} value={r.custom && !r.person_id ? '__custom' : r.person_id} onChange={(e) => {
                    if (e.target.value === '__custom') patch(r.key, { person_id: '', name: '', custom: true });
                    else { const p = cands.find((x) => x.id === e.target.value); patch(r.key, { person_id: e.target.value, name: p?.name ?? '', custom: false }); }
                  }}>
                    <option value="">Owner…</option>
                    {cands.map((p) => { const fits = p.rem >= r.hours || p.id === r.person_id; return <option key={p.id} value={p.id}>{fits ? `${p.name} · ${h(Math.max(0, p.rem))} free` : `${p.name} · over by ${h(r.hours - Math.max(0, p.rem))} (${h(Math.max(0, p.rem))} free)`}</option>; })}
                    <option value="__custom">Someone not in the list…</option>
                  </select>
                  {r.custom && <input autoFocus placeholder="Name" className={`${box} w-28`} value={r.name} onChange={(e) => { const n = e.target.value; patch(r.key, { name: n, person_id: n.trim() ? `name:${n.trim().toLowerCase()}` : '' }); }} />}
                </div>}
                project={<input aria-label="Project" className={`${box} w-full`} disabled readOnly value={project?.name ?? (draft.project_to_create || 'New project')} />}
                priority={<select aria-label="Priority" className={`${box} w-full`} value={r.priority} onChange={(e) => patch(r.key, { priority: e.target.value as Row['priority'] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select>}
                due={<input aria-label="Due date" type="date" className={`${box} w-full`} value={r.due} onChange={(e) => patch(r.key, { due: e.target.value })} />}
                subtaskCols="md:grid-cols-[1fr_180px_140px]"
                onAddSubtask={() => patch(r.key, { subs: [...r.subs, { uid: keyN.current++, title: '', person_id: r.person_id, name: r.name, due: r.due }] })}
                subtasks={r.subs.map((u) => ({ key: u.uid, title: u.title, meta: [people.find((x) => x.id === u.person_id)?.name ?? 'No owner', u.due].filter(Boolean).join(' · '), onDelete: () => patch(r.key, { subs: r.subs.filter((x) => x.uid !== u.uid) }), cells: [
                  <input aria-label="Sub-task" className={`${box} w-full`} value={u.title} onChange={(e) => patchSub(r.key, u.uid, { title: e.target.value })} placeholder="Action Item" />,
                  <select aria-label="Sub-task owner" className={`${box} w-full`} value={u.person_id} onChange={(e) => { const p = people.find((x) => x.id === e.target.value); patchSub(r.key, u.uid, { person_id: e.target.value, name: p?.name ?? '' }); }}><option value="">Owner…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>,
                  <input aria-label="Sub-task due date" type="date" className={`${box} w-full`} value={u.due} onChange={(e) => patchSub(r.key, u.uid, { due: e.target.value })} />,
                ] }))}
                toolbar={<>
                  <label className="flex items-center gap-1 text-xs text-slate-500">Hours <input aria-label="Hours" type="number" min="0" step="0.5" className={`${box} w-20`} value={r.hours || ''} onChange={(e) => patch(r.key, { hours: Math.max(0, Number(e.target.value) || 0) })} /></label>
                  <label className="flex items-center gap-1 text-xs text-slate-500">Week <select aria-label="Week" className={box} value={r.week} onChange={(e) => patch(r.key, { week: e.target.value, person_id: '', name: '', custom: false })}><option value={thisWeek}>This week</option><option value={nextWeek}>Next week</option></select></label>
                </>}
                notices={<>
                  {rem !== null && <p className={`mt-2 text-xs ${rem < 0 ? 'font-semibold text-red-700' : 'text-emerald-700'}`}>{rem < 0 ? `${r.name} is ${h(-rem)} short for this` : `OK · ${r.name} has ${h(rem)} left after this`}</p>}
                  {r.hours > 0 && !r.person_id && !anyRoom && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-900">
                      <span>Nobody has {h(r.hours)} free {r.week === thisWeek ? 'this' : 'next'} week.</span>
                      {r.week === thisWeek && <button type="button" className="rounded border border-amber-400 bg-white px-2 py-0.5 font-medium" onClick={() => patch(r.key, { week: nextWeek })}>Try next week</button>}
                      <button type="button" className="rounded border border-amber-400 bg-white px-2 py-0.5 font-medium" onClick={() => { if (!intake) { setErr('Add a title and project first, so the draft can be saved.'); return; } setRoomFor({ week: r.week, person_id: cands[0]?.id ?? '' }); }}>Make room</button>
                    </div>
                  )}
                </>}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-3">
        <button type="button" className="text-sm font-medium text-indigo-700" onClick={() => setRows((c) => [...c, { subs: [], key: keyN.current++, task: '', description: '', priority: 'medium', due: '', hours: 0, week: c[c.length - 1]?.week ?? thisWeek, person_id: '', name: '' }])}>+ Add task</button>
        <button type="button" className="text-sm font-medium text-indigo-700" onClick={autoAssign}>Auto-assign free people</button>
      </div>

      {roomFor && intake && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-sm">Make room: free up time for</b>
            <select aria-label="Whose time to free" className={box} value={roomFor.person_id} onChange={(e) => setRoomFor({ ...roomFor, person_id: e.target.value })}>{roomCandidates.map((p) => <option key={p.id} value={p.id}>{p.name} · {h(Math.max(0, p.free))} free</option>)}</select>
            <button type="button" className="text-xs text-slate-500 underline" onClick={() => setRoomFor(null)}>Close</button>
          </div>
          <p className="mb-2 text-xs text-slate-600">Their tasks, least important first. Push one to next week or give it to someone with room. Nothing changes until you approve.</p>
          {roomFor.person_id && <RoomList intakeId={intake.id} week={roomFor.week} personId={roomFor.person_id} personName={roomName} moves={moves} onStage={stageMove} />}
        </div>
      )}
      {moves.length > 0 && (
        <div className="mt-3 rounded-lg border border-slate-200 p-3 text-sm">
          <b>Changes you chose to other tasks</b>
          {moves.map((m) => (
            <div key={m.source + m.item_id} className="mt-1 flex flex-wrap items-center gap-2">
              <span>{m.action === 'move' ? `"${m.title}": ${m.from_name} → ${m.to_name}` : `"${m.title}": push to next week`}</span>
              {m.source === 'taskmandu' && <span className="rounded bg-red-50 px-1.5 text-xs text-red-700">changes the real Taskmandu task</span>}
              <button type="button" className="text-xs text-slate-500 underline" onClick={() => setMoves((cur) => cur.filter((x) => x !== m))}>Undo</button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Total hours</div><b>{h(total)}</b></div>
        <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Cost of the work</div><b>{fit ? money(fit.labour_cost) : '–'}</b></div>
        <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Suggested price{fit ? ` (+${fit.margin}%)` : ''}</div><b>{fit ? money(fit.suggested_quote) : '–'}</b></div>
      </div>
      {fit?.warnings?.map((w) => <p key={w} className="mt-1 text-xs text-amber-700">{w}</p>)}
      {overRows.length > 0 && <p role="status" className="mt-1 text-xs text-amber-700">Warning only, you can still approve: {overRows.map((r) => `${r.name || 'Someone'} is over their free hours for "${r.task || 'a task'}"`).join('; ')}.</p>}
      {(remoteMoves.length > 0 || needConfirm) && (
        <label className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <input type="checkbox" className="mt-1" checked={tick} onChange={(e) => setTick(e.target.checked)} />
          <span>I confirm this will change {remoteMoves.length || (needConfirm?.filter((c) => c.owner === 'taskmandu').length ?? 0)} real task(s) in Taskmandu (assignee or due date), visible to the team.</span>
        </label>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !canApprove} className={btnPrimary} onClick={() => void approve(tick)}>Approve and reserve the hours</button>
        {intake && <><button type="button" className="text-sm text-slate-500 underline" onClick={() => void setStatus('deferred')}>Put on hold</button><button type="button" className="text-sm text-slate-500 underline" onClick={() => void setStatus('rejected')}>Decline</button></>}
      </div>
      {!canApprove && (
        <p className="mt-2 text-xs text-slate-500">
          {!ready ? 'Add a request title.' : !hasProject ? 'Choose an existing project or name the project before approval.' : total <= 0 ? 'Add at least one task with hours.' : unassigned.length ? `Assign ${unassigned.length} more task(s).` : fit && !fit.ok ? fit.errors[0] : remoteMoves.length && !tick ? 'Tick the confirmation above.' : 'Checking…'}
        </p>
      )}
    </div>
  );
}
