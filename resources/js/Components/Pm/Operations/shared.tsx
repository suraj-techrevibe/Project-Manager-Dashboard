export const statusLabel = (v: string) => v.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const priorityLabel = (v: string) => v === 'auto' ? 'Auto' : statusLabel(v);
export const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
export const label = 'mb-1 block text-xs font-semibold text-slate-600';
export const primary = 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50';
export const secondary = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export function Pill({ value }: { value: string }) {
  const tone = ['urgent', 'rejected', 'cancelled'].includes(value) ? 'bg-rose-50 text-rose-700'
    : ['high', 'changes_requested', 'submitted_for_approval', 'paused'].includes(value) ? 'bg-amber-50 text-amber-800'
    : ['approved', 'completed', 'in_progress'].includes(value) ? 'bg-emerald-50 text-emerald-700'
    : 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${tone}`}>{statusLabel(value)}</span>;
}
