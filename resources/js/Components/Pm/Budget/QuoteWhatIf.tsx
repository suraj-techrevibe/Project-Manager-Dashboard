import { useState } from 'react';
import { hoursText, money, type CostRate } from '../../../lib/pmBudget';

const box = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';
const MIN_MARGIN = 20;

/** Average hourly cost of everyone who has a rate. Null when no rates are set. */
export function averageHourly(rates: CostRate[]): number | null {
  const list = rates.map((r) => r.hourly_rate).filter((v): v is number => typeof v === 'number' && v > 0);
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
}

/** Margin, margin % and the most hours a client budget can pay for at the average hourly rate. */
export function quote(budget: number, hours: number, hourly: number) {
  const cost = hours * hourly;
  const margin = budget - cost;
  return { cost, margin, marginPct: budget > 0 ? (margin / budget) * 100 : null, maxHours: hourly > 0 ? budget / hourly : 0 };
}

/** A what-if only. Nothing here is saved. */
export default function QuoteWhatIf({ rates }: { rates: CostRate[] }) {
  const [budget, setBudget] = useState('');
  const [hours, setHours] = useState('');
  const hourly = averageHourly(rates);
  const b = Number(budget); const h = Number(hours);
  const ready = hourly !== null && b > 0 && h > 0;
  const r = ready ? quote(b, h, hourly) : null;
  const low = r !== null && (r.marginPct === null || r.marginPct < MIN_MARGIN);

  return <details className="rounded-lg bg-slate-50 p-3">
    <summary className="cursor-pointer text-xs font-semibold text-slate-700">Quote what-if</summary>
    <div className="mt-3 space-y-3">
      <p className="text-xs text-slate-500">Try a client budget against estimated hours. Nothing is saved.</p>
      {hourly === null ? <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">Add cost rates first. The what-if uses the average hourly cost of your team.</p> : <>
        <div className="grid gap-2 sm:max-w-md sm:grid-cols-2">
          <label className="text-xs text-slate-600">Client budget (NPR)<input type="number" min="0" inputMode="decimal" className={box + ' mt-1'} value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
          <label className="text-xs text-slate-600">Estimated hours<input type="number" min="0" step="0.5" inputMode="decimal" className={box + ' mt-1'} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
        </div>
        <p className="text-xs text-slate-500">Average hourly cost: {money(hourly)} (across {rates.filter((x) => (x.hourly_rate ?? 0) > 0).length} people).</p>
        {r && <>
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
            <dt className="text-slate-600">Cost of {hoursText(h)}</dt><dd className="text-right">{money(r.cost)}</dd>
            <dt className="text-slate-600">Margin</dt><dd className={`text-right font-semibold ${low ? 'text-red-700' : 'text-slate-900'}`}>{money(r.margin)}{r.marginPct !== null ? ` · ${Math.round(r.marginPct * 10) / 10}%` : ''}</dd>
            <dt className="text-slate-600">Most hours this budget can afford</dt><dd className="text-right">{hoursText(r.maxHours)}</dd>
          </dl>
          {low && <p role="status" className="rounded-md bg-red-50 p-2 text-xs text-red-800">{r.margin < 0 ? 'This quote loses money at our average cost.' : `Margin is under ${MIN_MARGIN}%.`} Raise the budget or cut the hours.</p>}
        </>}
      </>}
    </div>
  </details>;
}
