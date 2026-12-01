import { useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { money, type BudgetData } from '../../../lib/pmBudget';
import { useEmployees } from '../Projects/ui';
import PersonSelect from '../ui/PersonSelect';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { budgetError } from './useBudgets';

const box = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';
type Row = { key: string; name: string; monthly: string };
const newKey = () => Math.random().toString(36).slice(2);

/** One monthly cost per person (Taskmandu staff or any typed name), used by every budget and weekly plan. */
export default function CostRates({ data, onSaved }: { data: BudgetData; onSaved: (next: BudgetData) => void }) {
  const { employees } = useEmployees();
  const [rows, setRows] = useState<Row[]>(() => data.rates.map((r) => ({ key: newKey(), name: r.name, monthly: String(r.monthly_cost) })));
  const [days, setDays] = useState(String(data.settings.working_days));
  const [hours, setHours] = useState(String(data.settings.hours_per_day));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const perMonth = Math.max(1, Number(days) * Number(hours));
  const update = (key: string, patch: Partial<Row>) => { setMessage(null); setRows((all) => all.map((r) => r.key === key ? { ...r, ...patch } : r)); };

  async function save() {
    const filled = rows.filter((r) => r.name.trim() || r.monthly.trim());
    if (filled.some((r) => !r.name.trim() || r.monthly.trim() === '')) { setMessage({ ok: false, text: 'Every row needs a person and a monthly cost.' }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await pmApi.saveCostRates({
        working_days: Number(days), hours_per_day: Number(hours),
        rates: filled.map((r) => ({
          name: r.name.trim(), monthly_cost: Number(r.monthly),
          employee_id: employees.find((e) => e.name.trim() === r.name.trim())?.employeeId
            ?? data.rates.find((x) => x.name === r.name)?.employee_id ?? null,
        })),
      });
      onSaved(res.data);
      setMessage({ ok: true, text: 'Cost rates saved.' });
    } catch (e) { setMessage({ ok: false, text: budgetError(e, 'Could not save the cost rates.') }); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3">
    <p className="text-xs text-slate-500">Set each person once. A typed name is kept here only and is never added to Taskmandu.</p>
    <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
      <label className="text-xs text-slate-600">Working days per month<input type="number" min="1" max="31" className={box + ' mt-1'} value={days} onChange={(e) => setDays(e.target.value)} /></label>
      <label className="text-xs text-slate-600">Hours per day<input type="number" min="1" max="24" step="0.5" className={box + ' mt-1'} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
    </div>
    {rows.map((row) => <div key={row.key} className="grid items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_120px_auto]">
      <PersonSelect value={row.name} onChange={(name) => update(row.key, { name })} className={box} ariaLabel="Person" />
      <input type="number" min="0" aria-label="Monthly cost" placeholder="Monthly cost (NPR)" className={box} value={row.monthly} onChange={(e) => update(row.key, { monthly: e.target.value })} />
      <span className="text-xs text-slate-500">{row.monthly ? `${money(Number(row.monthly) / perMonth)}/h` : ''}</span>
      <button type="button" className="justify-self-start text-xs text-red-600 hover:underline" onClick={() => { setMessage(null); setRows((all) => all.filter((r) => r.key !== row.key)); }}>Remove</button>
    </div>)}
    {message && <p role="status" className={`rounded-md p-2 text-xs ${message.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={btnSecondary} onClick={() => setRows((all) => [...all, { key: newKey(), name: '', monthly: '' }])}>+ Add person</button>
      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save cost rates'}</button>
    </div>
  </div>;
}
