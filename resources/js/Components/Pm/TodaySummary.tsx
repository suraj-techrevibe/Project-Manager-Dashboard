import { useEffect, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import type { TeamCal } from '../../lib/pmPlan';
import type { PmPage } from '../../lib/pmNav';
import type { WorkloadRow } from '../../types/pm';

type Props = {
  counts: { overdue: number; blocked: number; unassigned: number; due_today: number };
  workload: WorkloadRow[];
  followups: number;
  onGo: (page: PmPage) => void;
};

const tile = 'flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-300 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400';
const num = (n: number, bad: boolean) => <span className={`text-2xl font-semibold tabular-nums ${bad && n > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{n}</span>;

/** The three questions you open the app with: what needs me, who is loaded or away, what is waiting on me. */
export default function TodaySummary({ counts, workload, followups, onGo }: Props) {
  const [cal, setCal] = useState<TeamCal | null>(null);
  useEffect(() => { const d = new Date().toISOString().slice(0, 10); pmApi.teamCalendar(d, d).then(({ data }) => setCal(data)).catch(() => setCal(null)); }, []);
  const over = workload.filter((w) => w.capacity_status === 'over_target' || w.capacity_status === 'over_paid');
  const away = Array.from(new Set((cal?.leaves ?? []).filter((l) => l.status === 'Approved').map((l) => l.name).filter(Boolean)));
  return <section aria-label="Today at a glance" className="grid gap-3 md:grid-cols-3">
    <button type="button" className={tile} onClick={() => onGo('projects')}>
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Needs you</span>
      <span className="mt-2 flex items-baseline gap-4">
        <span className="flex flex-col">{num(counts.overdue, true)}<span className="text-xs text-slate-500">overdue</span></span>
        <span className="flex flex-col">{num(counts.blocked, true)}<span className="text-xs text-slate-500">blocked</span></span>
        <span className="flex flex-col">{num(counts.unassigned, true)}<span className="text-xs text-slate-500">no owner</span></span>
        <span className="flex flex-col">{num(counts.due_today, false)}<span className="text-xs text-slate-500">due today</span></span>
      </span>
    </button>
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
