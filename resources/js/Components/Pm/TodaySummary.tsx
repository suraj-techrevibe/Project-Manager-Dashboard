import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { pmApi } from '../../lib/pmApi';
import { requestActionFocus, type ActionFocus } from '../../lib/pmActionFocus';
import type { TeamCal } from '../../lib/pmPlan';
import type { PmPage } from '../../lib/pmNav';
import type { WorkloadRow } from '../../types/pm';

type Item = { id: number; title: string; status: string; priority: string; starred: boolean; due_date: string | null; follow_up_date: string | null; waiting_for: string | null; rank: number };
type Att = { starred: number; overdue: number; due_today: number; follow_ups_due: number; waiting_no_date: number; inbox_old: number; high_no_plan: number };
type Props = { workload: WorkloadRow[]; followups: number; onGo: (page: PmPage) => void };

const card = 'flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm';
const tile = `${card} transition hover:border-indigo-300 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`;
const num = (n: number, bad: boolean) => <span className={`text-2xl font-semibold tabular-nums ${bad && n > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{n}</span>;
const day = (v: string | null) => (v ? v.slice(0, 10) : null);
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const api = axios.create({ baseURL: '/pm/api' });

/** What you open the app with: the important things from your action list, who is loaded or away, and what is waiting on QA. */
export default function TodaySummary({ workload, followups, onGo }: Props) {
  const [cal, setCal] = useState<TeamCal | null>(null);
  const [items, setItems] = useState<Item[] | null>(null); const [att, setAtt] = useState<Att | null>(null);
  useEffect(() => { const d = localToday(); pmApi.teamCalendar(d, d).then(({ data }) => setCal(data)).catch(() => setCal(null)); }, []);
  const load = useCallback(() => { api.get('/action-items').then(({ data }) => { setItems(data.items ?? []); setAtt(data.attention ?? null); }).catch(() => setItems([])); }, []);
  useEffect(() => { load(); window.addEventListener('pm:action-items-changed', load); return () => window.removeEventListener('pm:action-items-changed', load); }, [load]);

  const go = (f: ActionFocus) => { requestActionFocus(f); onGo('action-list'); };
  const today = localToday();
  const focusFor = (i: Item): ActionFocus => {
    const due = day(i.due_date); const fu = day(i.follow_up_date);
    if (due && due < today) return { special: null, view: 'overdue' };
    if (due === today) return { special: null, view: 'today' };
    if (i.waiting_for && (!fu || fu <= today)) return { special: 'followups', view: 'open' };
    if (i.starred) return { special: 'starred', view: 'open' };
    return { special: null, view: 'open' };
  };
  const important = (items ?? []).filter((i) => (i.status === 'Open' || i.status === 'Waiting') && i.rank <= 4 && (i.starred || (day(i.due_date) && day(i.due_date)! <= today) || i.waiting_for)).sort((a, b) => a.rank - b.rank || (day(a.due_date) ?? '9').localeCompare(day(b.due_date) ?? '9')).slice(0, 4);
  const chips: { label: string; n: number; focus: ActionFocus; bad: boolean }[] = att ? [
    { label: 'starred', n: att.starred, focus: { special: 'starred', view: 'open' }, bad: false },
    { label: 'overdue', n: att.overdue, focus: { special: null, view: 'overdue' }, bad: true },
    { label: 'due today', n: att.due_today, focus: { special: null, view: 'today' }, bad: false },
    { label: 'follow-ups due', n: att.follow_ups_due + att.waiting_no_date, focus: { special: 'followups', view: 'open' }, bad: true },
  ] : [];

  const over = workload.filter((w) => w.capacity_status === 'over_target' || w.capacity_status === 'over_paid');
  const away = Array.from(new Set((cal?.leaves ?? []).filter((l) => l.status === 'Approved').map((l) => l.name).filter(Boolean)));
  return <section aria-label="Today at a glance" className="grid gap-3 md:grid-cols-[1.5fr_1fr_1fr]">
    <div className={card}>
      <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wide text-slate-500">My action list</span>
        <button type="button" className="text-xs font-medium text-indigo-700 hover:underline" onClick={() => go({ special: null, view: 'open' })}>Open all ›</button></div>
      <div className="mt-2 flex flex-wrap gap-2">{chips.map((c) => <button key={c.label} type="button" onClick={() => go(c.focus)} aria-label={`${c.n} ${c.label}. Open in action list`}
        className="flex flex-col rounded-lg px-2 py-1 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">{num(c.n, c.bad)}<span className="text-xs text-slate-500">{c.label}</span></button>)}</div>
      <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
        {items === null && <li className="py-2 text-xs text-slate-500">Loading…</li>}
        {items !== null && !important.length && <li className="py-2 text-xs text-emerald-700">Nothing urgent in your action list.</li>}
        {important.map((i) => { const due = day(i.due_date); const late = !!due && due < today; return <li key={i.id}>
          <button type="button" onClick={() => go(focusFor(i))} className="flex w-full items-center gap-2 py-1.5 text-left text-sm hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
            <span aria-hidden className={i.starred ? 'text-amber-500' : 'text-transparent'}>★</span>
            <span className="min-w-0 flex-1 truncate">{i.title}</span>
            <span className={`shrink-0 text-xs ${late ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>{late ? `late ${due}` : due === today ? 'today' : i.waiting_for ? `waiting: ${i.waiting_for}` : due ?? ''}</span></button></li>; })}
      </ul>
    </div>
    <button type="button" className={tile} onClick={() => onGo('team')}>
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Team today</span>
      <span className="mt-2 flex items-baseline gap-4">
        <span className="flex flex-col">{num(over.length, true)}<span className="text-xs text-slate-500">over capacity</span></span>
        <span className="flex flex-col">{num(away.length, false)}<span className="text-xs text-slate-500">on leave</span></span>
      </span>
      <span className="mt-1.5 truncate text-xs text-slate-500">{away.length ? `Away: ${away.join(', ')}` : over.length ? `Over: ${over.map((w) => w.name).join(', ')}` : 'Nobody away or over capacity'}</span>
    </button>
    <button type="button" className={tile} onClick={() => onGo('qa')}>
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Quality and follow-up</span>
      <span className="mt-2 flex items-baseline gap-4">
        <span className="flex flex-col">{num(followups, true)}<span className="text-xs text-slate-500">meeting items open</span></span>
      </span>
      <span className="mt-1.5 text-xs text-indigo-700">Open QA Center ›</span>
    </button>
  </section>;
}
