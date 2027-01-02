import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Icon } from './ui/kit';
import { pmApi } from '../../lib/pmApi';
import { requestActionFocus, type ActionFocus } from '../../lib/pmActionFocus';
import type { TeamCal } from '../../lib/pmPlan';
import type { PmPage } from '../../lib/pmNav';
import type { WorkloadRow } from '../../types/pm';

type Item = { id: number; title: string; status: string; priority: string; starred: boolean; due_date: string | null; follow_up_date: string | null; waiting_for: string | null; rank: number };
type Att = { starred: number; overdue: number; due_today: number; follow_ups_due: number; waiting_no_date: number; inbox_old: number; high_no_plan: number };
type Props = { workload: WorkloadRow[]; followups: number; onGo: (page: PmPage) => void };

const shell = 'relative overflow-hidden rounded-2xl border shadow-sm';
const tile = `${shell} flex flex-col p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`;
const num = (n: number, bad: boolean) => <span className={`text-3xl font-bold tabular-nums leading-none ${bad && n > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{n}</span>;
const Head = ({ icon, title, tint, action }: { icon: string; title: string; tint: string; action?: React.ReactNode }) => <div className="flex items-center justify-between gap-2">
  <span className="flex items-center gap-2"><span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tint}`}><Icon name={icon} className="h-4 w-4" /></span><span className="text-sm font-semibold text-slate-900">{title}</span></span>{action}</div>;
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
  const stat = ['bg-amber-50 ring-amber-100', 'bg-rose-50 ring-rose-100', 'bg-indigo-50 ring-indigo-100', 'bg-orange-50 ring-orange-100'];
  return <section aria-label="Today at a glance" className="grid gap-4 md:grid-cols-[1.6fr_1fr_1fr]">
    <div className={`${shell} border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-white p-5`}>
      <Head icon="check" title="My action list" tint="bg-indigo-600 text-white" action={<button type="button" className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50" onClick={() => go({ special: null, view: 'open' })}>Open all ›</button>} />
      <div className="pm-chips mt-4 grid grid-cols-4 gap-1.5 sm:gap-2">{chips.map((c, k) => <button key={c.label} type="button" onClick={() => go(c.focus)} aria-label={`${c.n} ${c.label}. Open in action list`}
        className={`flex flex-col gap-1.5 rounded-xl px-3 py-2.5 text-left max-sm:min-w-0 max-sm:items-center max-sm:gap-1 max-sm:px-1 max-sm:py-2 max-sm:text-center ring-1 transition hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${stat[k]}`}>{num(c.n, c.bad)}<span className="text-xs font-medium text-slate-600">{c.label}</span></button>)}</div>
      <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white/80">
        {items === null && <li className="px-3 py-3 text-xs text-slate-500">Loading…</li>}
        {items !== null && !important.length && <li className="px-3 py-3 text-sm text-emerald-700">Nothing urgent in your action list.</li>}
        {important.map((i) => { const due = day(i.due_date); const late = !!due && due < today; return <li key={i.id}>
          <button type="button" onClick={() => go(focusFor(i))} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-slate-800 transition hover:bg-indigo-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400">
            <span aria-hidden className={`w-4 text-center ${i.starred ? 'text-amber-500' : 'text-slate-300'}`}>{i.starred ? '★' : '•'}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{i.title}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${late ? 'bg-rose-100 text-rose-700' : due === today ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{late ? `late · ${due}` : due === today ? 'today' : i.waiting_for ? `waiting · ${i.waiting_for}` : due ?? 'starred'}</span></button></li>; })}
      </ul>
    </div>
    <button type="button" className={`${tile} border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-white`} onClick={() => onGo('team')}>
      <Head icon="users" title="Team today" tint="bg-emerald-600 text-white" />
      <span className="mt-4 flex items-end gap-6">
        <span className="flex flex-col gap-1.5">{num(over.length, true)}<span className="text-xs font-medium text-slate-600">over capacity</span></span>
        <span className="flex flex-col gap-1.5">{num(away.length, false)}<span className="text-xs font-medium text-slate-600">on leave</span></span>
      </span>
      <span className="mt-4 rounded-lg bg-white/80 px-3 py-2 text-xs text-slate-600 ring-1 ring-emerald-100">{away.length ? `Away: ${away.join(', ')}` : over.length ? `Over: ${over.map((w) => w.name).join(', ')}` : 'Nobody away or over capacity'}</span>
    </button>
    <button type="button" className={`${tile} border-violet-100 bg-gradient-to-br from-violet-50 via-white to-white`} onClick={() => onGo('qa')}>
      <Head icon="target" title="Quality and follow-up" tint="bg-violet-600 text-white" />
      <span className="mt-4 flex flex-col gap-1.5">{num(followups, true)}<span className="text-xs font-medium text-slate-600">meeting items open</span></span>
      <span className="mt-4 text-xs font-semibold text-violet-700">Open QA Center ›</span>
    </button>
  </section>;
}
