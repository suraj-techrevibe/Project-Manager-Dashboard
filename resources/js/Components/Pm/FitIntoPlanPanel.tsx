import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import type { PmAllocation, PmFit, PmIntake, PmMove, PmRoom, PmRoomItem } from '../../types/pm';
import { btnPrimary, btnSecondary } from './ui/kit';

type Person = { id: string; name: string };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Sunday that starts the working week (Saturday rolls to the next one). */
function weekStart(offset: number): string {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + (d.getDay() === 6 ? 1 : -d.getDay()) + offset * 7);
  return iso(d);
}
const h = (n: number) => `${Math.round(n * 10) / 10}h`;
const money = (n: number) => `NPR ${Math.round(n).toLocaleString('en-US')}`;
const field = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm';


/** One person's work for a week, lowest priority first. Moves are staged on the request, never saved from here. */
function PersonWork({ intakeId, week, personId, personName, moves, onStage }: { intakeId: number; week: string; personId: string; personName: string; moves: PmMove[]; onStage: (m: PmMove) => void }) {
  const [room, setRoom] = useState<PmRoom | null>(null);
  const key = JSON.stringify(moves);
  useEffect(() => {
    let live = true;
    pmApi.intakeRoom(intakeId, { week, person_id: personId, staged_moves: moves }).then((r) => live && setRoom(r.data)).catch(() => live && setRoom(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeId, week, personId, key]);
  if (!room) return <p className="mt-1 text-xs text-slate-500">Loading {personName}'s work…</p>;
  const stage = (it: PmRoomItem, patch: Partial<PmMove>) => onStage({ week, source: it.source as PmMove['source'], item_id: it.id, title: it.title, action: 'move', from_id: personId, from_name: personName, ...patch });
  return (
    <div className="mt-1 rounded-lg border border-slate-200 bg-white p-2">
      <p className="text-xs text-slate-600">{personName}: {h(room.person?.used_hours ?? 0)} used of {h(room.person?.target_hours ?? 0)} · {h(Math.max(0, room.person?.free_hours ?? 0))} free (with staged moves).</p>
      {room.items.length === 0 && <p className="mt-1 text-xs text-slate-500">Nothing else this week.</p>}
      {room.items.map((it) => (
        <div key={it.source + it.id} className="mt-1 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-1 text-xs">
          <span className="min-w-40 flex-1"><b>{it.title}</b> <span className="text-slate-500">· {it.project_name ?? (it.source === 'plan' ? 'Plan' : it.source)} · {h(it.hours)}{it.assumed ? ' (assumed)' : ''} · {it.priority ?? 'no priority'}{it.due ? ` · due ${it.due}` : ''}</span>{it.suggest && <span className="ml-1 rounded bg-emerald-50 px-1 text-emerald-700">suggested</span>}</span>
          {it.locked ? <span className="text-slate-400">{it.locked}</span> : (
            <>
              <select aria-label={`Move ${it.title} to`} className="rounded border border-slate-300 bg-white px-1 py-0.5" value="" onChange={(e) => { const t = room.targets.find((x) => x.id === e.target.value); if (t) stage(it, { action: 'move', to_id: t.id, to_name: t.name }); }}>
                <option value="">Move to…</option>
                {room.targets.map((t) => { const ok = t.free >= it.hours && (it.source === 'plan' || t.taskmandu); return <option key={t.id} value={t.id} disabled={!ok}>{ok ? `${t.name} (${h(t.free)} free)` : `${t.name} · no room`}</option>; })}
              </select>
              <button type="button" disabled={!it.can_defer} title={it.active ? 'Already started' : undefined} className="rounded border border-slate-300 bg-white px-1.5 py-0.5 disabled:opacity-40" onClick={() => stage(it, { action: 'defer', new_due: room.new_due })}>Defer to next week</button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * "Fit into plan": one request, whole estimate, hours per person for this and next week,
 * free hours from the shared capacity number, labour cost and a suggested quote.
 * Nothing is reserved until the request is approved, and approval is refused if anyone would exceed free hours.
 */
export default function FitIntoPlanPanel({ item, onChange }: { item: PmIntake; onChange: (next: PmIntake) => void }) {
  const weeks = useMemo(() => [weekStart(0), weekStart(1)], []);
  const [estimate, setEstimate] = useState<string>(item.estimate_hours ? String(item.estimate_hours) : '');
  const [rows, setRows] = useState<PmAllocation[]>(item.allocations ?? []);
  const [people, setPeople] = useState<Person[]>([]);
  const [fit, setFit] = useState<PmFit | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [moves, setMoves] = useState<PmMove[]>(item.staged_moves ?? []);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PmMove[] | null>(null);
  const approved = item.status === 'approved';
  const stageMove = (m: PmMove) => setMoves((cur) => [...cur.filter((x) => !(x.source === m.source && x.item_id === m.item_id)), m]);

  useEffect(() => {
    let live = true;
    pmApi.capacity({}).then((r) => live && setPeople(Object.values(r.data.people).map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)))).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const body = useMemo(() => ({ estimate_hours: Number(estimate) || 0, allocations: rows.filter((r) => r.hours > 0), staged_moves: moves }), [estimate, rows, moves]);
  useEffect(() => {
    const t = setTimeout(() => { pmApi.fitIntake(item.id, body).then((r) => setFit(r.data.fit)).catch(() => setFit(null)); }, 350);
    return () => clearTimeout(t);
  }, [item.id, body]);

  const update = (i: number, patch: Partial<PmAllocation>) => setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const free = (week: string, id: string) => fit?.weeks.find((w) => w.from === week)?.people.find((p) => p.person_id === id);

  async function save(status?: 'approved', confirmed = false) {
    setBusy(true); setMsg(null);
    try {
      const r = await pmApi.updateIntake(item.id, { estimate_hours: body.estimate_hours || null, allocations: body.allocations, staged_moves: moves, ...(status ? { status } : {}), ...(confirmed ? { confirm_taskmandu: true } : {}) });
      setConfirm(null);
      onChange(r.data.intake);
      setMsg(status ? 'Approved. These hours now count against each person\'s free hours.' : 'Saved. Nothing is reserved until you approve.');
    } catch (e) {
      const err = e as { response?: { data?: { message?: string; needs_confirmation?: boolean; changes?: PmMove[] } } };
      if (err.response?.data?.needs_confirmation) { setConfirm(err.response.data.changes ?? []); setMsg(null); } else setMsg(err.response?.data?.message ?? 'Could not save.');
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/30 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <h5 className="text-sm font-semibold text-slate-900">Fit into plan</h5>
        <label className="text-xs font-semibold text-slate-700">Whole-request estimate (hours)
          <input type="number" min="0" step="0.5" value={estimate} onChange={(e) => setEstimate(e.target.value)} className={`${field} ml-2 w-24 font-normal`} />
        </label>
      </div>

      {weeks.map((week, wi) => {
        const list = rows.map((r, i) => ({ r, i })).filter((x) => x.r.week === week);
        return (
          <div key={week} className="mt-3">
            <div className="text-xs font-semibold text-slate-700">{wi === 0 ? 'This week' : 'Next week'} · Sun {week}</div>
            {list.map(({ r, i }) => {
              const f = free(week, r.person_id);
              return (
                <div key={i} className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <select aria-label="Person" value={r.person_id} className={field} onChange={(e) => {
                    const p = people.find((x) => x.id === e.target.value);
                    if (e.target.value === '__custom') { setCustom((c) => ({ ...c, [`${week}${i}`]: '' })); update(i, { person_id: '', name: '' }); } else update(i, { person_id: e.target.value, name: p?.name ?? '' });
                  }}>
                    <option value="">{custom[`${week}${i}`] !== undefined ? 'Custom name…' : 'Choose person'}</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    <option value="__custom">+ Custom name (this request only)</option>
                  </select>
                  {custom[`${week}${i}`] !== undefined && !r.person_id && (
                    <input autoFocus placeholder="Name" className={`${field} w-36`} value={custom[`${week}${i}`]} onChange={(e) => { const n = e.target.value; setCustom((c) => ({ ...c, [`${week}${i}`]: n })); update(i, { name: n, person_id: n.trim() ? `name:${n.trim().toLowerCase()}` : '' }); if (!n.trim()) update(i, { person_id: '' }); }} />
                  )}
                  <input type="number" min="0" step="0.5" aria-label="Hours" value={r.hours || ''} placeholder="hours" className={`${field} w-20`} onChange={(e) => update(i, { hours: Math.max(0, Number(e.target.value) || 0) })} />
                  {f && <span className={f.over_by > 0 ? 'text-xs font-semibold text-red-700' : 'text-xs text-slate-500'}>{f.over_by > 0 ? `No room: ${h(Math.max(0, f.free))} free, ${h(f.over_by)} too many` : `${h(f.free - f.requested)} left after this`}{f.assumed_count ? ` · ${f.assumed_count} assumed` : ''}</span>}
                  {r.person_id && !r.person_id.startsWith('name:') && <button type="button" className="text-xs font-medium text-indigo-700" onClick={() => setOpen(open === `${week}|${r.person_id}` ? null : `${week}|${r.person_id}`)}>{open === `${week}|${r.person_id}` ? 'Hide work' : 'Make room'}</button>}
                  <button type="button" className="text-xs text-slate-400 hover:text-rose-600" onClick={() => setRows((cur) => cur.filter((_, k) => k !== i))}>Remove</button>
                  {open === `${week}|${r.person_id}` && <div className="w-full"><PersonWork intakeId={item.id} week={week} personId={r.person_id} personName={r.name} moves={moves} onStage={stageMove} /></div>}
                </div>
              );
            })}
            <button type="button" className="mt-1 text-xs font-medium text-indigo-700" onClick={() => setRows((cur) => [...cur, { week, person_id: '', name: '', hours: 0 }])}>+ Add person</button>
          </div>
        );
      })}

      {moves.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs">
          <b>Staged changes (not saved to anything until you approve)</b>
          {moves.map((m) => (
            <div key={m.source + m.item_id} className="mt-1 flex flex-wrap items-center gap-2">
              <span>{m.action === 'move' ? `Move "${m.title}" from ${m.from_name} to ${m.to_name}` : `Defer "${m.title}" to ${m.new_due}`}{m.source === 'taskmandu' ? ' · changes Taskmandu' : ' · local plan'}</span>
              <button type="button" className="text-slate-500 underline" onClick={() => setMoves((cur) => cur.filter((x) => x !== m))}>Undo</button>
            </div>
          ))}
          <button type="button" className="mt-1 text-slate-500 underline" onClick={() => { setMoves([]); setMsg('Staged changes cancelled.'); }}>Cancel all staged changes</button>
        </div>
      )}
      {confirm && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2 text-xs">
          <b>Confirm: these Taskmandu tasks will change for the team</b>
          {confirm.filter((c) => c.owner === 'taskmandu').map((c) => (
            <div key={c.item_id} className="mt-1">{c.title}{c.project ? ` (${c.project})` : ''}: {c.action === 'move' ? `assignee ${c.from_name} → ${c.to_name}` : `due ${c.old_due ?? 'none'} → ${c.new_due}`}</div>
          ))}
          <div className="mt-2 flex gap-2"><button type="button" disabled={busy} className={btnPrimary} onClick={() => void save('approved', true)}>Confirm and apply</button><button type="button" className={btnSecondary} onClick={() => setConfirm(null)}>Back</button></div>
        </div>
      )}
      {fit && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-white p-2 text-xs"><div className="text-slate-500">Planned / estimate</div><b className="text-sm">{h(fit.allocated_hours)} / {h(fit.estimate_hours)}</b></div>
          <div className="rounded-lg bg-white p-2 text-xs"><div className="text-slate-500">Labour cost (hours × rate)</div><b className="text-sm">{money(fit.labour_cost)}</b></div>
          <div className="rounded-lg bg-white p-2 text-xs"><div className="text-slate-500">Suggested quote · {fit.margin}% margin</div><b className="text-sm">{money(fit.suggested_quote)}</b></div>
        </div>
      )}
      {fit && fit.errors.length > 0 && <ul className="mt-2 space-y-0.5 text-xs text-red-700">{fit.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {fit && fit.warnings?.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-amber-700">{fit.warnings.map((e) => <li key={e}>{e}</li>)}</ul>}
      {!item.linked_project_id && !item.project_to_create && <p className="mt-1 text-xs text-amber-700">Pick a Taskmandu project (Edit) before approving.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} className={btnSecondary} onClick={() => void save()}>Save fit</button>
        {!approved && <button type="button" disabled={busy || !fit?.ok} className={btnPrimary} onClick={() => void save('approved')}>Approve & reserve hours</button>}
        {approved && <span className="text-xs font-semibold text-emerald-700">Approved · hours reserved</span>}
        {msg && <span className="text-xs text-slate-600">{msg}</span>}
      </div>
    </div>
  );
}
