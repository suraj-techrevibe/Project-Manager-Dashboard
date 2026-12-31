import { useEffect, useMemo, useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { pmApi } from '../../../lib/pmApi';
import { dn, leaveIn, leaveText, sameName, type Staff, type TeamCal } from '../../../lib/pmPlan';
import { Card, H2, Warn, inputCls, muted, type Props } from './shared';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const sunday = (s: string) => addDays(s, -new Date(`${s}T00:00:00Z`).getUTCDay());

/** Who is away and which days are public holidays, from Taskmandu's calendar, so you know whom to assign. */
export default function CalendarView({ ctx }: Props) {
  const [start, setStart] = useState(() => sunday(ctx.today)); const [weeks, setWeeks] = useState(2);
  const [cal, setCal] = useState<TeamCal | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [all, setAll] = useState(false);
  const end = addDays(start, weeks * 7 - 1);
  const load = (fresh = false) => { setBusy(true); setError(''); pmApi.teamCalendar(start, end, fresh).then(({ data }) => setCal(data)).catch((e) => setError(e?.response?.data?.message || 'Could not load the Taskmandu calendar.')).finally(() => setBusy(false)); };
  useEffect(() => { load(); }, [start, weeks]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i)), [start, weeks]);
  const view = cal ? { ...ctx, cal } : ctx;
  const known: Staff[] = ctx.people.filter((p) => p.employee_id);
  // Anyone on leave who cannot be matched to a staff member still gets a row, so nobody is hidden.
  const strays: Staff[] = []; (cal?.leaves ?? []).forEach((l) => { if (l.name && !ctx.people.some((p) => leaveIn(view, p, l.start, l.end).includes(l)) && !strays.some((s) => sameName(s.name, l.name))) strays.push({ id: `name:${l.name}`, employee_id: null, name: l.name, monthly: 0, util: 100 }); });
  const people: Staff[] = [...known, ...strays];
  const off = (d: string) => cal?.days_off.find((h) => h.start <= d && h.end >= d);
  const leaveNames = new Set(people.filter((p) => leaveIn(view, p, start, end).length).map((p) => p.id));
  const shown = all ? people : people.filter((p) => leaveNames.has(p.id));
  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900">Team calendar</h2><p className={muted}>Leave and holidays from Taskmandu. Staff on leave are marked when you assign a task, and their leave hours come off their capacity. Read only.</p></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" className={btnSecondary} onClick={() => setStart(addDays(start, -7))}>‹ Week</button><button type="button" className={btnSecondary} onClick={() => setStart(sunday(ctx.today))}>This week</button><button type="button" className={btnSecondary} onClick={() => setStart(addDays(start, 7))}>Week ›</button>
        <select aria-label="Weeks shown" className={inputCls} value={weeks} onChange={(e) => setWeeks(+e.target.value)}>{[1, 2, 4, 6].map((n) => <option key={n} value={n}>{n} week{n > 1 ? 's' : ''}</option>)}</select>
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => load(true)}>{busy ? 'Loading…' : 'Refresh'}</button></div></div>
    {error && <Warn tone="r">{error}</Warn>}
    {cal?.notes.map((n) => <Warn key={n}>{n}</Warn>)}
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2"><H2>{dn(start)} – {dn(end)} · {leaveNames.size} on leave</H2>
        <label className={`${muted} flex items-center gap-1.5`}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show everyone</label></div>
      <div className="mt-2 overflow-x-auto"><table className="w-full border-collapse text-xs" style={{ minWidth: 120 + days.length * 44 }}>
        <thead><tr><th className="sticky left-0 bg-white px-2 py-1 text-left font-semibold text-slate-600">Person</th>{days.map((d) => { const h = off(d); const sat = new Date(`${d}T00:00:00Z`).getUTCDay() === 6;
          return <th key={d} title={h?.title} className={`px-1 py-1 text-center font-medium ${d === ctx.today ? 'text-indigo-700' : 'text-slate-500'} ${h?.office_closed ? 'bg-red-50' : sat ? 'bg-slate-50' : ''}`}>{dn(d).split(' ').slice(0, 2).join(' ')}{h && <div className="font-normal text-red-700">{h.title.slice(0, 10)}</div>}</th>; })}</tr></thead>
        <tbody>{shown.map((p) => <tr key={p.id} className="border-t border-slate-100"><td className="sticky left-0 whitespace-nowrap bg-white px-2 py-1.5 font-medium text-slate-800">{p.name}</td>{days.map((d) => { const l = leaveIn(view, p, d)[0]; const h = off(d);
          return <td key={d} title={l ? leaveText(l) + (l.reason ? ` · ${l.reason}` : '') : undefined} className={`px-1 py-1.5 text-center ${l ? (l.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800') : h?.office_closed ? 'bg-red-50' : ''}`}>{l ? (l.status === 'Approved' ? 'Off' : '?') : ''}</td>; })}</tr>)}
          {!shown.length && <tr><td colSpan={days.length + 1} className="px-2 py-4 text-center text-sm text-slate-500">{busy ? 'Loading…' : 'Nobody is on leave in this period.'}</td></tr>}</tbody></table></div>
      <p className={`${muted} mt-2`}><span className="rounded bg-emerald-100 px-1.5 text-emerald-800">Off</span> approved leave · <span className="rounded bg-amber-100 px-1.5 text-amber-800">?</span> waiting for approval · <span className="rounded bg-red-50 px-1.5 text-red-700">red</span> office closed. Hover a cell for details.</p>
    </Card>
    {(cal?.events.length ?? 0) > 0 && <Card><H2>Company events</H2><ul className="mt-1 text-sm text-slate-700">{cal!.events.map((e, i) => <li key={i}>{dn(e.start)}{e.end !== e.start ? ` – ${dn(e.end)}` : ''} · {e.title}</li>)}</ul></Card>}
    {(cal?.days_off.length ?? 0) > 0 && <Card><H2>Holidays</H2><ul className="mt-1 text-sm text-slate-700">{cal!.days_off.map((h, i) => <li key={i}>{dn(h.start)}{h.end !== h.start ? ` – ${dn(h.end)}` : ''} · {h.title}{h.office_closed ? ' · office closed' : ''}</li>)}</ul></Card>}
  </div>;
}
