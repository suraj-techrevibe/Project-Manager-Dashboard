import { useState } from 'react';
import { shown, stage, type Ctx, type Task } from '../../../lib/pmPlan';

export type Chip = { key: string; label: string; cls: string; on: string; count?: number };

/**
 * Status filter chips. Nothing selected = the default view and every chip is light.
 * Click a chip to select it (bright); the list then shows only the selected statuses. "Show all" clears it.
 */
export function FilterChips({ chips, selected, onToggle, onReset, label = 'Filter by status', hint, extra }: {
  chips: Chip[]; selected: string[]; onToggle: (k: string) => void; onReset: () => void; label?: string; hint?: string; extra?: React.ReactNode;
}) {
  return <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
    <span className="mr-1 text-xs text-slate-500">Show</span>
    {chips.map((c) => { const on = selected.includes(c.key);
      return <button key={c.key} type="button" aria-pressed={on} onClick={() => onToggle(c.key)}
        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${on ? `${c.on} shadow-sm ring-2 ring-offset-1 ring-slate-300` : `${c.cls} hover:brightness-95`}`}>
        {c.label}{c.count !== undefined && <span className="ml-1 tabular-nums opacity-80">{c.count}</span>}</button>; })}
    {extra}
    {selected.length > 0
      ? <button type="button" className="text-xs text-indigo-700 underline" onClick={onReset}>Clear filter</button>
      : hint && <span className="text-xs text-slate-400">{hint}</span>}
  </div>;
}

export function useChipSelection() {
  const [selected, setSelected] = useState<string[]>([]);
  return { selected, toggle: (k: string) => setSelected((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k])), reset: () => setSelected([]) };
}

/** Every status a project task can show, in the order people think about them. */
export const TASK_BUCKETS: Chip[] = [
  { key: 'backlog', label: 'Backlog', cls: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200', on: 'bg-amber-500 text-white' },
  { key: 'planned', label: 'In a plan', cls: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200', on: 'bg-teal-600 text-white' },
  { key: 'unpushed', label: 'Not pushed', cls: 'bg-white text-slate-700 ring-1 ring-slate-300', on: 'bg-slate-700 text-white' },
  { key: 'assigned', label: 'Assigned', cls: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200', on: 'bg-sky-600 text-white' },
  { key: 'progress', label: 'In progress', cls: 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200', on: 'bg-indigo-600 text-white' },
  { key: 'review', label: 'In review', cls: 'bg-violet-50 text-violet-800 ring-1 ring-violet-200', on: 'bg-violet-600 text-white' },
  { key: 'blocked', label: 'Blocked', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200', on: 'bg-rose-600 text-white' },
  { key: 'done', label: 'Completed', cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200', on: 'bg-emerald-600 text-white' },
  { key: 'archived', label: 'Archived', cls: 'bg-slate-50 text-slate-600 ring-1 ring-slate-200', on: 'bg-slate-500 text-white' },
  { key: 'cancelled', label: 'Cancelled', cls: 'bg-slate-50 text-slate-500 ring-1 ring-slate-200', on: 'bg-slate-400 text-white' },
];
/** Hidden unless chosen: finished and dropped work. */
const HIDDEN_BY_DEFAULT = ['done', 'archived', 'cancelled'];

export function bucket(ctx: Ctx, t: Task): string {
  const k = shown(ctx, t);
  if (k === 'backlog' || k === 'planned' || k === 'archived' || k === 'cancelled') return k;
  return stage(ctx, t) === 'cancelled' ? 'cancelled' : stage(ctx, t);
}
export const passes = (selected: string[], b: string) => (selected.length ? selected.includes(b) : !HIDDEN_BY_DEFAULT.includes(b));
export const bucketChips = (ctx: Ctx, tasks: Task[]): Chip[] => TASK_BUCKETS.map((c) => ({ ...c, count: tasks.filter((t) => bucket(ctx, t) === c.key).length }));
