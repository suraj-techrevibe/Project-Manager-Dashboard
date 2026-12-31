import { useEffect, useState, type ReactNode } from 'react';
import { btnSecondary } from '../ui/kit';
import { LABELS, labelOf, STAGES, dn, hr, num, shown, stage, state, type Ctx, type Shown, type Task } from '../../../lib/pmPlan';
import type { PlanApi } from './usePlanManager';
import { openInQaCenter } from '../../../lib/pmNav';

export type View = { v: 'week' | 'plans' | 'edit' | 'projects' | 'pedit' | 'proposal' | 'requests' | 'backlog' | 'staff' | 'util' | 'profit' | 'guide' | 'paste' | 'weekpaste' | 'calendar'; id?: number; plan?: number };
export type Props = { api: PlanApi; ctx: Ctx; go: (v: View) => void };

export const inputCls = 'min-h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50 disabled:text-slate-500';
export const card = 'min-w-0 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-4 lg:p-5';
export const lbl = 'block min-w-0 text-xs font-medium text-slate-600';
export const muted = 'text-xs text-slate-500';

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={`${card} ${className}`}>{children}</section>;
export const H2 = ({ children }: { children: ReactNode }) => <h2 className="text-base font-semibold tracking-tight text-slate-900">{children}</h2>;
export const Stat = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: string }) => (
  <div className={card}><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p><p className={`text-2xl font-semibold tabular-nums ${tone ?? 'text-slate-900'}`}>{value}</p>{note && <p className={muted}>{note}</p>}</div>
);
export const HEALTH: { key: string; label: string; color: string }[] = [
  { key: 'done', label: 'Completed', color: '#059669' },
  { key: 'review', label: 'In review', color: '#8b5cf6' },
  { key: 'progress', label: 'In progress', color: '#4f46e5' },
  { key: 'assigned', label: 'Assigned', color: '#0ea5e9' },
  { key: 'blocked', label: 'Blocked', color: '#e11d48' },
  { key: 'ext', label: 'In Taskmandu only', color: '#bae6fd' },
  { key: 'unpushed', label: 'Not pushed', color: '#cbd5e1' },
];
/** Two overlapping bars. Top: hours by Taskmandu status (grey = still only in the plan). Bottom: pushed share (green) over the whole plan (grey), with a capacity marker when given. */
export function HealthBar({ hours, cap, compact }: { hours: Record<string, number>; cap?: number; compact?: boolean }) {
  const sum = HEALTH.reduce((a, h) => a + (hours[h.key] || 0), 0); const scale = Math.max(sum, cap ?? 0, 0.0001);
  const pushed = (hours.done || 0) + (hours.review || 0) + (hours.progress || 0) + (hours.assigned || 0) + (hours.blocked || 0);
  const plan = sum - (hours.ext || 0); const pct = (n: number) => `${(n / scale) * 100}%`;
  const tip = HEALTH.filter((h) => hours[h.key] > 0).map((h) => `${h.label}: ${Math.round(hours[h.key] * 10) / 10}h`).join(' · ') || 'Nothing planned';
  if (sum <= 0 && !cap) return null;
  return <div className="mt-2" title={tip} role="img" aria-label={`Health: ${tip}`}>
    <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-100">
      <div className="flex h-full">{HEALTH.map((h) => hours[h.key] > 0 && <div key={h.key} style={{ width: pct(hours[h.key]), background: h.color }} />)}</div>
      {cap !== undefined && cap > 0 && <div className="absolute inset-y-0 w-0.5 bg-slate-900/70" style={{ left: pct(cap) }} title={`Capacity ${Math.round(cap * 10) / 10}h`} />}</div>
    <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200"><div className="h-1 bg-emerald-500" style={{ width: plan > 0 ? `${Math.min(100, (pushed / plan) * 100)}%` : '0%' }} /></div>
    {!compact && <p className="mt-1 text-[11px] text-slate-500">{HEALTH.filter((h) => hours[h.key] > 0).map((h) => <span key={h.key} className="mr-2 inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm" style={{ background: h.color }} />{h.label} {Math.round(hours[h.key] * 10) / 10}h</span>)}<span className="mr-2">· Pushed {plan > 0 ? Math.round((pushed / plan) * 100) : 0}% of plan</span></p>}
  </div>;
}
export const Bar = ({ pct, color = '#4f46e5' }: { pct: number; color?: string }) => <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} /></div>;
export const Warn = ({ tone = 'w', children }: { tone?: 'w' | 'r' | 'i'; children: ReactNode }) => (
  <div className={`rounded-lg px-3 py-2 text-xs ${tone === 'r' ? 'bg-red-50 text-red-700' : tone === 'i' ? 'bg-indigo-50 text-slate-800' : 'bg-amber-50 text-amber-800'}`}>{children}</div>
);
export const Table = ({ children, min = 520 }: { children: ReactNode; min?: number }) => <div className="w-full min-w-0 overflow-x-auto rounded-xl border border-slate-100"><table className="w-full border-collapse text-sm" style={{ minWidth: `max(100%, ${min}px)` }}>{children}</table></div>;
export const th = 'border-b border-slate-200 px-2 py-1.5 text-left text-xs font-semibold text-slate-600';
export const td = 'border-b border-slate-100 px-2 py-1.5 align-top';

const STATE_CLS: Record<Shown, string> = {
  backlog: 'bg-slate-100 text-slate-600', planned: 'bg-indigo-50 text-indigo-700', progress: 'bg-amber-50 text-amber-800', done: 'bg-emerald-50 text-emerald-800',
  cancelled: 'bg-red-50 text-red-700', archived: 'bg-slate-100 text-slate-600', todo: 'bg-slate-100 text-slate-600',
};
export const LABEL: Record<Shown, string> = { backlog: 'Backlog', planned: 'Planned', progress: 'In progress', done: 'Done', archived: 'Archived', cancelled: 'Cancelled', todo: 'To do' };
export const StatePill = ({ ctx, t }: { ctx: Ctx; t: Task }) => { const k = shown(ctx, t); return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATE_CLS[k]}`}>{LABEL[k]}</span>; };
/** One badge for the whole journey: Not pushed, or the live Taskmandu stage (so you know what not to push again). */
export const LabelBadge = ({ t, plan }: { t: Task; plan?: { label?: import('../../../lib/pmPlan').Label } }) => { const k = LABELS.find((x) => x.key === labelOf(t, plan))!; return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${k.cls}`} title={k.key === 'important' ? 'Important: directed work' : 'Regular: filler, moved out first when Important work arrives'}>{k.name}</span>; };
export const StagePill = ({ ctx, t }: { ctx: Ctx; t: Task }) => { const k = stage(ctx, t); if (k === 'cancelled') return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Cancelled</span>; const s = STAGES.find((x) => x.key === k)!;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`} title={k === 'unpushed' ? 'Not in Taskmandu yet' : !t.tmid ? 'Found in Taskmandu with the same title. It will be linked, never created again.' : 'Already in Taskmandu, it will not be pushed again'}>{k === 'unpushed' ? s.label : `✓ ${s.label}${!t.tmid ? ' · matched' : ''}`}</span>; };
export const SentPill = ({ ctx, t }: { ctx: Ctx; t: Task }) => {
  if (!t.tmid) return null; const l = ctx.live[t.tmid];
  return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">{l ? `Taskmandu: ${l.status}` : 'Sent to Taskmandu'}</span>;
};

/** A number box that lets you clear it and type decimals without the value jumping around. */
export function NumField({ value, onCommit, className = '', ...rest }: { value: number | ''; onCommit: (n: number) => void; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [s, setS] = useState(value === '' || value === 0 ? '' : String(value));
  useEffect(() => { if (num(s) !== num(value)) setS(value === '' || value === 0 ? '' : String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <input {...rest} type="number" min="0" className={`${inputCls} ${className}`} value={s} onChange={(e) => { setS(e.target.value); onCommit(e.target.value === '' ? 0 : num(e.target.value)); }} />;
}

/** Two-step button for deleting: the first press asks, the second does it. */
export function ConfirmButton({ label, sure = 'Sure? Delete', onConfirm, className = '' }: { label: string; sure?: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = window.setTimeout(() => setArmed(false), 4000); return () => window.clearTimeout(t); }, [armed]);
  return <button type="button" className={`${btnSecondary} ${armed ? '!border-red-400 !text-red-700' : ''} ${className}`} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>{armed ? sure : label}</button>;
}

export const dueText = (ctx: Ctx, t: Task) => {
  const k = state(ctx, t); const late = !['done', 'archived', 'cancelled'].includes(k) && t.due && t.due < ctx.today;
  return <span className={late ? 'font-medium text-red-700' : ''}>due {dn(t.due)}{late ? ' · overdue' : ''}</span>;
};
export const hrs = hr;

/** The "⋯" entry for a task waiting on review: straight to its QA item. Nothing for other tasks. */
export const qaMenuItems = (taskId: string | null | undefined, inReview: boolean) => (inReview && taskId ? [{ label: 'QA in QA Center', onSelect: () => openInQaCenter(taskId) }] : []);

