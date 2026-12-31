import type { ReactNode } from 'react';

/** Colourful, dependency-free charts for the proposals report. */
export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone: string }) {
  return <div className={`rounded-2xl p-4 text-white shadow-sm ${tone}`}>
    <div className="text-xs font-medium uppercase tracking-wide opacity-90">{label}</div>
    <div className="mt-1 text-3xl font-bold leading-none">{value}</div>
    {sub && <div className="mt-2 text-xs opacity-90">{sub}</div>}
  </div>;
}

export function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`} style={{ breakInside: 'avoid' }}>
    <h4 className="mb-3 text-sm font-semibold text-slate-800">{title}</h4>{children}
  </section>;
}

export type Slice = { key: string; label: string; value: number; hex: string };

export function Donut({ slices, centre }: { slices: Slice[]; centre: string }) {
  const total = slices.reduce((n, s) => n + s.value, 0);
  let offset = 25; // start at 12 o'clock
  return <div className="flex flex-wrap items-center gap-4">
    <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0" role="img" aria-label="Proposals by status">
      <circle cx="21" cy="21" r="15.9155" fill="none" stroke="#f1f5f9" strokeWidth="6" />
      {total > 0 && slices.filter(s => s.value > 0).map(s => {
        const len = (s.value / total) * 100;
        const el = <circle key={s.key} cx="21" cy="21" r="15.9155" fill="none" stroke={s.hex} strokeWidth="6" strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={offset} />;
        offset -= len;
        return el;
      })}
      <text x="21" y="21.5" textAnchor="middle" className="fill-slate-800" style={{ fontSize: 8, fontWeight: 700 }}>{centre}</text>
      <text x="21" y="27" textAnchor="middle" className="fill-slate-500" style={{ fontSize: 3.2 }}>proposals</text>
    </svg>
    <ul className="space-y-1 text-sm">
      {slices.map(s => <li key={s.key} className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: s.hex }} /><span className="text-slate-700">{s.label}</span><span className="ml-auto pl-4 font-semibold text-slate-900">{s.value}</span></li>)}
    </ul>
  </div>;
}

/** One horizontal bar per row, split into coloured segments. */
export function StackedBars({ rows, format = (n: number) => String(n) }: { rows: { label: string; segments: Slice[] }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r.segments.reduce((n, s) => n + s.value, 0)));
  if (!rows.length) return <p className="text-sm text-slate-500">Nothing to show.</p>;
  return <ul className="space-y-2.5">
    {rows.map(r => {
      const total = r.segments.reduce((n, s) => n + s.value, 0);
      return <li key={r.label}>
        <div className="mb-1 flex justify-between text-xs"><span className="truncate font-medium text-slate-700">{r.label}</span><span className="text-slate-500">{format(total)}</span></div>
        <div className="flex h-3.5 overflow-hidden rounded-full bg-slate-100" style={{ width: '100%' }}>
          <div className="flex h-full" style={{ width: `${(total / max) * 100}%` }}>
            {r.segments.filter(s => s.value > 0).map(s => <div key={s.key} title={`${s.label}: ${format(s.value)}`} style={{ width: `${(s.value / total) * 100}%`, background: s.hex }} />)}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}

export function Legend({ items }: { items: { label: string; hex: string }[] }) {
  return <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">{items.map(i => <span key={i.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.hex }} />{i.label}</span>)}</div>;
}
