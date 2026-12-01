import { useEffect, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { estimate, hourlyFor, hoursText, money, type BudgetData, type BudgetInput, type ProjectBudget } from '../../../lib/pmBudget';
import { useEmployees } from '../Projects/ui';
import PersonSelect from '../ui/PersonSelect';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { printEstimate } from './printEstimate';
import { budgetError } from './useBudgets';

const box = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';
type Line = { key: string; person: string; employee_id: string | null; description: string; hours: string };
const newKey = () => Math.random().toString(36).slice(2);
const blankLine = (description = '', hours = ''): Line => ({ key: newKey(), person: '', employee_id: null, description, hours });
const today = () => new Date().toLocaleDateString('en-CA');
const SUPPORT: [string, number][] = [
  ['Planning and requirements', 0.08], ['Meetings and reviews', 0.05], ['Coordination and follow-ups', 0.10],
  ['Quality assurance', 0.15], ['Testing', 0.10], ['Revisions', 0.08], ['Deployment follow-up and handover', 0.05],
];

/** The draft budget for one business: estimate it, send it, then record the approval. */
export default function BudgetEditor({ data, projectId, projectName, draft, onDirty, onChanged }: {
  data: BudgetData; projectId: string; projectName: string; draft: ProjectBudget | null;
  onDirty: (dirty: boolean) => void;
  onChanged: (change: 'saved' | 'removed') => Promise<void>;
}) {
  const { employees } = useEmployees();
  const [id, setId] = useState<number | null>(draft?.id ?? null);
  const [scope, setScope] = useState(draft?.scope ?? '');
  const [start, setStart] = useState(draft?.start_date ?? '');
  const [target, setTarget] = useState(draft?.target_date ?? '');
  const [contingency, setContingency] = useState(String(draft?.contingency_percent ?? 10));
  const [lines, setLines] = useState<Line[]>(() => draft?.lines.length
    ? draft.lines.map((l) => ({ key: newKey(), person: l.person ?? '', employee_id: l.employee_id, description: l.description ?? '', hours: String(l.hours) }))
    : [blankLine()]);
  const [approving, setApproving] = useState(false);
  const [approvedBy, setApprovedBy] = useState('');
  const [approvedOn, setApprovedOn] = useState(today);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const input = (): BudgetInput => ({
    scope: scope.trim() || null, start_date: start || null, target_date: target || null, contingency_percent: Number(contingency) || 0,
    lines: lines.filter((l) => l.person.trim() || l.description.trim() || l.hours.trim()).map((l) => ({
      person: l.person.trim(), employee_id: l.employee_id, description: l.description.trim(), hours: Number(l.hours) || 0,
    })),
  });
  const current = input();
  const [savedCopy, setSavedCopy] = useState(() => JSON.stringify(input()));
  const dirty = JSON.stringify(current) !== savedCopy;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty]);
  const sum = estimate(data.rates, current.lines, current.contingency_percent);
  const update = (key: string, patch: Partial<Line>) => { setMessage(null); setLines((all) => all.map((l) => l.key === key ? { ...l, ...patch } : l)); };

  function addSupport() {
    if (lines.some((l) => SUPPORT.some(([label]) => label === l.description))) { setMessage({ ok: false, text: 'Supporting work is already listed. Adjust those hours instead.' }); return; }
    const base = lines.reduce((total, l) => total + (Number(l.hours) || 0), 0);
    if (base <= 0) { setMessage({ ok: false, text: 'Enter the main work hours first.' }); return; }
    setLines((all) => [...all, ...SUPPORT.map(([label, ratio]) => blankLine(label, String(Math.max(0.5, Math.ceil(base * ratio * 2) / 2))))]);
    setMessage({ ok: true, text: 'Suggested supporting hours added. Choose who does each one and adjust the hours.' });
  }

  async function persist(): Promise<number> {
    const body = input();
    let savedId = id;
    if (savedId !== null) await pmApi.updateBudget(savedId, body);
    else {
      savedId = (await pmApi.createBudget({ ...body, project_id: projectId, project_name: projectName })).data.budget.id;
      setId(savedId);
    }
    setSavedCopy(JSON.stringify(body));
    return savedId;
  }

  async function run(action: () => Promise<'saved' | 'removed'>, fallback: string) {
    setBusy(true); setMessage(null);
    try {
      const change = await action();
      if (change === 'saved') setMessage({ ok: true, text: 'Draft budget saved.' });
      await onChanged(change);
    } catch (e) { setMessage({ ok: false, text: budgetError(e, fallback) }); }
    finally { setBusy(false); }
  }

  const save = () => run(async () => { await persist(); return 'saved'; }, 'Could not save the budget.');
  const approve = () => {
    if (!approvedBy.trim()) { setMessage({ ok: false, text: 'Choose or type who approved it.' }); return; }
    void run(async () => {
      const saved = await persist();
      await pmApi.approveBudget(saved, { approved_by: approvedBy.trim(), approved_on: approvedOn, approval_note: note.trim() || null });
      return 'removed';
    }, 'Could not record the approval. Your draft is kept.');
  };
  const remove = () => {
    if (id === null || !window.confirm('Delete this draft budget?')) return;
    void run(async () => { await pmApi.deleteBudget(id); return 'removed'; }, 'Could not delete the draft.');
  };

  return <div className="space-y-3 rounded-lg border border-slate-200 p-3">
    <h3 className="text-sm font-semibold text-slate-900">{id === null ? 'New budget' : `Draft budget${draft ? ` · revision ${draft.revision}` : ''}`}</h3>
    <label className="block text-xs text-slate-600">Scope: what was asked for and what counts as done<textarea rows={2} className={box + ' mt-1'} value={scope} onChange={(e) => setScope(e.target.value)} /></label>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-xs text-slate-600">Count weeks from<input type="date" className={box + ' mt-1'} value={start} onChange={(e) => setStart(e.target.value)} /></label>
      <label className="text-xs text-slate-600">Target completion<input type="date" className={box + ' mt-1'} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <label className="text-xs text-slate-600">Contingency %<input type="number" min="0" max="100" className={box + ' mt-1'} value={contingency} onChange={(e) => setContingency(e.target.value)} /></label>
    </div>
    <p className="text-[11px] text-slate-500">Leave “Count weeks from” empty to count every weekly plan for this business.</p>
    {lines.map((line, i) => {
      const hours = Number(line.hours) || 0;
      const rate = hourlyFor(data.rates, line.employee_id, line.person);
      return <div key={line.key} className="grid items-center gap-2 rounded-lg bg-slate-50 p-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_90px_120px_auto]">
        <input aria-label={`Work ${i + 1}`} placeholder="Work" maxLength={300} className={box} value={line.description} onChange={(e) => update(line.key, { description: e.target.value })} />
        <PersonSelect ariaLabel={`Person ${i + 1}`} className={box} value={line.person} extra={data.rates.map((r) => r.name)}
          onChange={(person) => update(line.key, { person, employee_id: employees.find((e) => e.name.trim() === person)?.employeeId ?? data.rates.find((r) => r.name === person)?.employee_id ?? null })} />
        <input type="number" min="0" step="0.5" aria-label={`Hours ${i + 1}`} placeholder="Hours" className={box} value={line.hours} onChange={(e) => update(line.key, { hours: e.target.value })} />
        <span className="text-xs text-slate-600">{!hours ? '' : rate === null ? <span className="text-amber-700">No cost rate</span> : money(hours * rate)}</span>
        <button type="button" className="justify-self-start text-xs text-red-600 hover:underline" onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}>Remove</button>
      </div>;
    })}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={btnSecondary} onClick={() => setLines((all) => [...all, blankLine()])}>+ Add line</button>
      <button type="button" className={btnSecondary} onClick={addSupport}>Suggest supporting hours</button>
    </div>
    <div className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-950">
      <b>Total: {hoursText(sum.hours)} · {money(sum.amount)}</b>
      <span className="ml-2 text-xs">includes {Number(contingency) || 0}% contingency</span>
      {sum.missing.length > 0 && <p className="mt-1 text-xs text-amber-800">Cost is incomplete. Add a cost rate for: {sum.missing.join(', ')}.</p>}
    </div>
    {approving && <div className="space-y-2 rounded-lg border border-green-200 bg-green-50 p-3">
      <p className="text-xs text-slate-600">Record the approval once you have it. The figures above are then locked as this revision.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="text-xs text-slate-600">Approved by<div className="mt-1"><PersonSelect ariaLabel="Approved by" className={box} value={approvedBy} onChange={setApprovedBy} /></div></div>
        <label className="text-xs text-slate-600">Approved on<input type="date" className={box + ' mt-1'} value={approvedOn} onChange={(e) => setApprovedOn(e.target.value)} /></label>
      </div>
      <input aria-label="Approval note" placeholder="Note or conditions (optional)" className={box} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2"><button type="button" className={btnPrimary} disabled={busy || !approvedOn} onClick={approve}>{busy ? 'Saving…' : 'Confirm approval'}</button><button type="button" className={btnSecondary} onClick={() => setApproving(false)}>Cancel</button></div>
    </div>}
    {message && <p role="status" className={`rounded-md p-2 text-xs ${message.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save draft budget'}</button>
      <button type="button" className={btnSecondary} disabled={!current.lines.length} onClick={() => printEstimate(projectName, current, data.rates)}>Print estimate</button>
      {!approving && <button type="button" className={btnSecondary} disabled={busy || sum.hours <= 0 || sum.missing.length > 0} onClick={() => setApproving(true)}>Mark approved…</button>}
      {id !== null && <button type="button" className="ml-auto text-xs text-red-600 hover:underline" disabled={busy} onClick={remove}>Delete draft</button>}
    </div>
  </div>;
}
