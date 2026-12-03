import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import { visitPm } from '../../lib/pmNav';
import type { PmAllocation, PmFit, PmIntake, PmMove, PmRoom, PmRoomItem, Project } from '../../types/pm';
import { btnPrimary, btnSecondary } from './ui/kit';

type Person = { id: string; name: string };
type Row = { person_id: string; name: string; hours: number; custom?: boolean };
export type Draft = { title: string; description: string; priority: 'low' | 'medium' | 'high' | 'critical'; due: string; source: PmIntake['source_type']; linked_project_id: string; project_to_create: string };
export const blankDraft = (): Draft => ({ title: '', description: '', priority: 'medium', due: '', source: 'boss', linked_project_id: '', project_to_create: '' });

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function weekStart(offset: number): string {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (d.getDay() === 6 ? 1 : -d.getDay()) + offset * 7);
  return iso(d);
}
const h = (n: number) => `${Math.round(n * 10) / 10}h`;
const money = (n: number) => `NPR ${Math.round(n).toLocaleString('en-US')}`;
const box = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm';
const label = 'block text-xs font-semibold text-slate-700';
const STEPS = ['What is it?', 'Who and how many hours?', 'Make room', 'Approve'];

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
              {room.targets.map((t) => { const ok = t.free >= it.hours && (it.source === 'plan' || t.taskmandu); return <option key={t.id} value={`to:${t.id}`} disabled={!ok}>{ok ? `Give to ${t.name} (${h(t.free)} free)` : `Give to ${t.name} (no room)`}</option>; })}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}

export default function RequestFlow({ intake: initial, projects, prefillDraft, onSaved, onClose }: { intake: PmIntake | null; projects: Project[]; prefillDraft?: Draft; onSaved: (i: PmIntake) => void; onClose: () => void }) {
  const [intake, setIntake] = useState<PmIntake | null>(initial);
  const approved = intake?.status === 'approved';
  const [step, setStep] = useState(approved ? 4 : 1);
  const [draft, setDraft] = useState<Draft>(() => prefillDraft ?? (initial ? { title: initial.title, description: initial.description ?? '', priority: initial.priority, due: initial.requested_due_at ?? '', source: initial.source_type, linked_project_id: initial.linked_project_id ?? '', project_to_create: initial.project_to_create ?? '' } : blankDraft()));
  const thisWeek = weekStart(0), nextWeek = weekStart(1);
  const firstWeek = initial?.allocations?.[0]?.week;
  const [week, setWeek] = useState(firstWeek && firstWeek >= nextWeek ? nextWeek : thisWeek);
  const [estimate, setEstimate] = useState(initial?.estimate_hours ? String(initial.estimate_hours) : '');
  const [rows, setRows] = useState<Row[]>(() => (initial?.allocations ?? []).filter((a) => a.week === (firstWeek && firstWeek >= nextWeek ? nextWeek : thisWeek)).map((a) => ({ person_id: a.person_id, name: a.name, hours: a.hours, custom: a.person_id.startsWith('name:') })));
  const otherWeeks = useMemo(() => (intake?.allocations ?? []).filter((a) => a.week !== week), [intake?.allocations, week]);
  const [moves, setMoves] = useState<PmMove[]>(initial?.staged_moves ?? []);
  const [people, setPeople] = useState<Person[]>([]);
  const [fit, setFit] = useState<PmFit | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [needConfirm, setNeedConfirm] = useState<PmMove[] | null>(null);
  const [tick, setTick] = useState(false);

  useEffect(() => {
    let live = true;
    pmApi.capacity({}).then((r) => live && setPeople(Object.values(r.data.people).map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)))).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const allocations: PmAllocation[] = useMemo(() => [
    ...rows.filter((r) => r.person_id && r.hours > 0).map((r) => ({ week, person_id: r.person_id, name: r.name, hours: r.hours })),
    ...otherWeeks,
  ], [rows, week, otherWeeks]);
  const body = useMemo(() => ({ estimate_hours: Number(estimate) || 0, allocations, staged_moves: moves }), [estimate, allocations, moves]);
  useEffect(() => {
    if (!intake || step < 2) return;
    const t = setTimeout(() => { pmApi.fitIntake(intake.id, body).then((r) => setFit(r.data.fit)).catch(() => setFit(null)); }, 350);
    return () => clearTimeout(t);
  }, [intake?.id, body, step]);

  const thisWeekFit = fit?.weeks.find((w) => w.from === week);
  const personFit = (id: string) => thisWeekFit?.people.find((p) => p.person_id === id);
  const overloaded = (thisWeekFit?.people ?? []).filter((p) => p.over_by > 0);
  const needsRoom = overloaded.length > 0 || moves.length > 0;
  const stageMove = (m: PmMove) => setMoves((cur) => [...cur.filter((x) => !(x.source === m.source && x.item_id === m.item_id)), m]);
  const fail = (e: unknown, fallback: string) => { const r = (e as { response?: { data?: { message?: string } } }).response?.data?.message; setErr(r ?? fallback); };

  async function saveStep1() {
    if (!draft.title.trim()) { setErr('Give the request a title.'); return; }
    if (!draft.linked_project_id && !draft.project_to_create.trim()) { setErr('Choose the Taskmandu project, or type the name of a new one.'); return; }
    const project = projects.find((p) => p._id === draft.linked_project_id);
    const fields = {
      title: draft.title.trim(), description: draft.description.trim() || null, priority: draft.priority, requested_due_at: draft.due || null, source_type: draft.source,
      linked_project_id: project?._id ?? null, linked_project_name: project?.name ?? null, project_to_create: project ? null : draft.project_to_create.trim(),
    };
    setBusy(true); setErr(null);
    try {
      const r = intake ? await pmApi.updateIntake(intake.id, fields) : await pmApi.createIntake({ kind: 'request', ...fields });
      setIntake(r.data.intake); onSaved(r.data.intake); setStep(2);
    } catch (e) { fail(e, 'Could not save.'); } finally { setBusy(false); }
  }

  async function saveHours(next: number) {
    if (!intake) return;
    if (!(Number(estimate) > 0)) { setErr('Enter the total hours the whole request needs.'); return; }
    if (!allocations.some((a) => a.week === week)) { setErr('Add at least one person with hours.'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await pmApi.updateIntake(intake.id, { estimate_hours: Number(estimate), allocations, staged_moves: moves });
      setIntake(r.data.intake); onSaved(r.data.intake); setStep(next);
    } catch (e) { fail(e, 'Could not save.'); } finally { setBusy(false); }
  }

  /** Free the hours by pushing the lowest-priority, not-started tasks to next week. Only suggests; you can undo each one. */
  async function suggest() {
    if (!intake) return;
    setBusy(true); setErr(null);
    try {
      let staged = [...moves];
      for (const p of overloaded) {
        let need = p.over_by;
        const room = (await pmApi.intakeRoom(intake.id, { week, person_id: p.person_id, staged_moves: staged })).data;
        for (const it of room.items) {
          if (need <= 0) break;
          if (!it.suggest || !it.can_defer) continue;
          staged = [...staged, { week, source: it.source as PmMove['source'], item_id: it.id, title: it.title, action: 'defer', from_id: p.person_id, from_name: p.name, new_due: room.new_due }];
          need -= it.hours;
        }
      }
      setMoves(staged);
      if (staged.length === moves.length) setErr('Nothing can be pushed automatically (only High/Critical or already-started tasks are left). Choose by hand, or cut the hours.');
    } catch (e) { fail(e, 'Could not suggest.'); } finally { setBusy(false); }
  }

  async function approve(confirmed: boolean) {
    if (!intake) return;
    setBusy(true); setErr(null);
    try {
      const r = await pmApi.updateIntake(intake.id, { estimate_hours: Number(estimate) || null, allocations, staged_moves: moves, status: 'approved', ...(confirmed ? { confirm_taskmandu: true } : {}) });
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

  const remoteMoves = moves.filter((m) => m.source === 'taskmandu');

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{intake ? intake.title : 'New request'}</h3>
        <button type="button" className="text-sm text-slate-500 hover:text-slate-800" onClick={onClose}>← Back to requests</button>
      </div>
      <ol className="mt-3 flex flex-wrap gap-2 text-sm">
        {STEPS.map((s, i) => {
          const n = i + 1; const can = !approved && intake && n < step;
          return <li key={s}><button type="button" disabled={!can} onClick={() => can && setStep(n)} className={`rounded-full px-3 py-1 font-medium ${n === step ? 'bg-indigo-600 text-white' : n < step ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>{n}. {n === 3 && step > 3 && !needsRoom ? 'Make room (skipped)' : s}</button></li>;
        })}
      </ol>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

      {step === 1 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className={`${label} sm:col-span-2`}>What is the request?<input autoFocus className={`${box} mt-1 w-full font-normal`} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Add booking page to the website" /></label>
          <label className={label}>Who asked?<select className={`${box} mt-1 w-full font-normal`} value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value as Draft['source'] })}><option value="boss">Boss</option><option value="client">Client</option><option value="team">My team</option><option value="self">Me</option><option value="other">Other</option></select></label>
          <label className={label}>Which project / business?
            <select className={`${box} mt-1 w-full font-normal`} value={draft.linked_project_id} onChange={(e) => setDraft({ ...draft, linked_project_id: e.target.value })}>
              <option value="">New project (not in Taskmandu yet)</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select></label>
          {!draft.linked_project_id && <label className={`${label} sm:col-span-2`}>New project name<input className={`${box} mt-1 w-full font-normal`} value={draft.project_to_create} onChange={(e) => setDraft({ ...draft, project_to_create: e.target.value })} placeholder="Name to use when the project is created in Taskmandu" /></label>}
          <label className={label}>How important?<select className={`${box} mt-1 w-full font-normal`} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Draft['priority'] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label>
          <label className={label}>Wanted by<input type="date" className={`${box} mt-1 w-full font-normal`} value={draft.due} onChange={(e) => setDraft({ ...draft, due: e.target.value })} /></label>
          <label className={`${label} sm:col-span-2`}>Details (optional)<textarea rows={2} className={`${box} mt-1 w-full font-normal`} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="button" disabled={busy} className={btnPrimary} onClick={() => void saveStep1()}>Next: who does it →</button>
            {intake && <><button type="button" className="text-sm text-slate-500 underline" onClick={() => void setStatus('deferred')}>Put on hold</button><button type="button" className="text-sm text-slate-500 underline" onClick={() => void setStatus('rejected')}>Decline</button></>}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className={label}>Total hours for the whole request<input type="number" min="0" step="0.5" value={estimate} onChange={(e) => setEstimate(e.target.value)} className={`${box} mt-1 block w-32 font-normal`} /></label>
            <div className={label}>Which week does the work start?
              <div className="mt-1 flex gap-2">{[[thisWeek, 'This week'], [nextWeek, 'Next week']].map(([w, l]) => <button key={w} type="button" onClick={() => { setWeek(w); setRows([]); setMoves([]); }} className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${week === w ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white text-slate-600'}`}>{l}</button>)}</div>
            </div>
          </div>
          <div>
            <p className="text-xs text-slate-500">Hours for {week === thisWeek ? 'this' : 'next'} week only (week starting Sunday {week}). The rest of the request can be planned later.</p>
            {rows.map((r, i) => {
              const f = personFit(r.person_id);
              return (
                <div key={i} className="mt-2 flex flex-wrap items-center gap-2">
                  <select aria-label="Person" className={box} value={r.custom && !r.person_id ? '__custom' : r.person_id} onChange={(e) => {
                    if (e.target.value === '__custom') setRows((c) => c.map((x, k) => (k === i ? { ...x, person_id: '', name: '', custom: true } : x)));
                    else { const p = people.find((x) => x.id === e.target.value); setRows((c) => c.map((x, k) => (k === i ? { ...x, person_id: e.target.value, name: p?.name ?? '', custom: false } : x))); }
                  }}>
                    <option value="">Choose person</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    <option value="__custom">Someone not in the list…</option>
                  </select>
                  {r.custom && <input autoFocus placeholder="Name" className={`${box} w-36`} value={r.name} onChange={(e) => { const n = e.target.value; setRows((c) => c.map((x, k) => (k === i ? { ...x, name: n, person_id: n.trim() ? `name:${n.trim().toLowerCase()}` : '' } : x))); }} />}
                  <input type="number" min="0" step="0.5" aria-label="Hours" placeholder="hours" className={`${box} w-24`} value={r.hours || ''} onChange={(e) => setRows((c) => c.map((x, k) => (k === i ? { ...x, hours: Math.max(0, Number(e.target.value) || 0) } : x)))} />
                  {f && <span className={`text-sm ${f.over_by > 0 ? 'font-semibold text-red-700' : 'text-emerald-700'}`}>{f.over_by > 0 ? `Not enough time: only ${h(Math.max(0, f.free))} free` : `OK · ${h(f.free - f.requested)} still free after this`}</span>}
                  <button type="button" className="text-xs text-slate-400 hover:text-rose-600" onClick={() => setRows((c) => c.filter((_, k) => k !== i))}>Remove</button>
                </div>
              );
            })}
            <button type="button" className="mt-2 text-sm font-medium text-indigo-700" onClick={() => setRows((c) => [...c, { person_id: '', name: '', hours: 0 }])}>+ Add a person</button>
          </div>
          {fit && (
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Planned / total</div><b>{h(fit.allocated_hours)} / {h(fit.estimate_hours)}</b></div>
              <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Cost of the work</div><b>{money(fit.labour_cost)}</b></div>
              <div className="rounded-lg bg-slate-50 p-3 text-sm"><div className="text-xs text-slate-500">Suggested price (+{fit.margin}%)</div><b>{money(fit.suggested_quote)}</b></div>
            </div>
          )}
          {fit?.warnings?.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}
          <div className="flex gap-2"><button type="button" className={btnSecondary} onClick={() => setStep(1)}>← Back</button><button type="button" disabled={busy} className={btnPrimary} onClick={() => void saveHours(3)}>Next →</button></div>
        </div>
      )}

      {step === 3 && (
        <div className="mt-4 space-y-4">
          {!needsRoom && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Everyone has enough free time. Nothing to move.</div>}
          {overloaded.length > 0 && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {overloaded.map((p) => <div key={p.person_id}><b>{p.name}</b> needs {h(p.over_by)} more free time.</div>)}
              <p className="mt-1 text-xs">Push their less important tasks to next week, or give them to someone with room. Nothing changes until you approve in the last step.</p>
              <button type="button" disabled={busy} className={`${btnSecondary} mt-2`} onClick={() => void suggest()}>Suggest for me</button>
            </div>
          )}
          {needsRoom && overloaded.length === 0 && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Everyone fits now ✓</div>}
          {moves.length > 0 && (
            <div className="rounded-lg border border-slate-200 p-3 text-sm">
              <b>Changes you chose</b>
              {moves.map((m) => (
                <div key={m.source + m.item_id} className="mt-1 flex flex-wrap items-center gap-2">
                  <span>{m.action === 'move' ? `"${m.title}": ${m.from_name} → ${m.to_name}` : `"${m.title}": push to next week`}</span>
                  {m.source === 'taskmandu' && <span className="rounded bg-red-50 px-1.5 text-xs text-red-700">changes the real Taskmandu task</span>}
                  <button type="button" className="text-xs text-slate-500 underline" onClick={() => setMoves((cur) => cur.filter((x) => x !== m))}>Undo</button>
                </div>
              ))}
            </div>
          )}
          {overloaded.map((p) => <div key={p.person_id}><h4 className="mb-1 text-sm font-semibold">{p.name}'s tasks this week (least important first)</h4><RoomList intakeId={intake!.id} week={week} personId={p.person_id} personName={p.name} moves={moves} onStage={stageMove} /></div>)}
          {fit && fit.errors.length > 0 && <ul className="space-y-0.5 text-xs text-red-700">{fit.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="flex gap-2"><button type="button" className={btnSecondary} onClick={() => setStep(2)}>← Back</button><button type="button" disabled={busy || !fit?.ok} className={btnPrimary} onClick={() => void saveHours(4)}>Next: approve →</button></div>
        </div>
      )}

      {step === 4 && intake && (
        <div className="mt-4 space-y-3">
          {approved || ok ? (
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
              <b>Approved.</b> The hours are reserved for each person, so everyone's free hours already show them.
              <div className="mt-2 flex flex-wrap gap-2">
                {intake.linked_project_id
                  ? <button type="button" className={btnPrimary} onClick={() => visitPm('brief', { intake: String(intake.id) })}>Create the tasks in Taskmandu →</button>
                  : <span className="text-xs text-amber-800">Create the project "{intake.project_to_create}" in Taskmandu first, then pick it in step 1 to create tasks.</span>}
                <button type="button" className={btnSecondary} onClick={onClose}>Back to requests</button>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <div><b>{draft.title}</b> · {draft.priority} · {draft.linked_project_id ? projects.find((p) => p._id === draft.linked_project_id)?.name : `new project "${draft.project_to_create}"`}{draft.due ? ` · wanted by ${draft.due}` : ''}</div>
                <ul className="mt-2 space-y-0.5">{allocations.map((a, i) => <li key={i}>{a.name}: {h(a.hours)} in the week of {a.week}</li>)}</ul>
                {fit && <div className="mt-2 text-xs text-slate-600">Total {h(fit.allocated_hours)} of {h(fit.estimate_hours)} · cost {money(fit.labour_cost)} · suggested price {money(fit.suggested_quote)}</div>}
              </div>
              {moves.length > 0 && <div className="rounded-lg border border-slate-200 p-3 text-sm"><b>Also changes</b>{moves.map((m) => <div key={m.source + m.item_id}>{m.action === 'move' ? `"${m.title}": ${m.from_name} → ${m.to_name}` : `"${m.title}": pushed to next week`}{m.source === 'taskmandu' ? ' (Taskmandu)' : ' (weekly plan)'}</div>)}</div>}
              {(remoteMoves.length > 0 || needConfirm) && (
                <label className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                  <input type="checkbox" className="mt-1" checked={tick} onChange={(e) => setTick(e.target.checked)} />
                  <span>I confirm this will change {remoteMoves.length || (needConfirm?.filter((c) => c.owner === 'taskmandu').length ?? 0)} real task(s) in Taskmandu (assignee or due date), visible to the team.</span>
                </label>
              )}
              {fit && !fit.ok && <ul className="space-y-0.5 text-xs text-red-700">{fit.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
              <div className="flex gap-2"><button type="button" className={btnSecondary} onClick={() => setStep(needsRoom ? 3 : 2)}>← Back</button>
                <button type="button" disabled={busy || !fit?.ok || (remoteMoves.length > 0 && !tick)} className={btnPrimary} onClick={() => void approve(tick)}>Approve and reserve the hours</button></div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
