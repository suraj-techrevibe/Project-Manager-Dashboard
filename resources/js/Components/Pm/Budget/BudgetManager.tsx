import { useRef, useState } from 'react';
import { currentBudget, hoursText, isOver, money, projectUsage, type ProjectBudget } from '../../../lib/pmBudget';
import { pmApi } from '../../../lib/pmApi';
import type { Project } from '../../../types/pm';
import { btnSecondary } from '../ui/kit';
import BudgetEditor from './BudgetEditor';
import CostRates from './CostRates';
import QuoteWhatIf from './QuoteWhatIf';
import { printEstimate } from './printEstimate';
import { budgetError, type Budgets } from './useBudgets';

const box = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';

/** Cost rates and one budget per business (Taskmandu project). Tasks are planned in the weekly plan only. */
export default function BudgetManager({ budgets, projects }: { budgets: Budgets; projects: Project[] }) {
  const { data, setData, failed, reload } = budgets;
  const [projectId, setProjectId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Bumped after a delete or approval so the editor starts again from what is saved.
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  const dirty = useRef(false);
  const openProject = (id: string) => {
    if (id === projectId || (dirty.current && !window.confirm('Discard the unsaved budget changes?'))) return;
    setProjectId(id); setError(''); setNotice('');
  };

  const names = new Map<string, string>();
  data?.budgets.forEach((b) => names.set(b.project_id, b.project_name));
  projects.forEach((p) => names.set(p._id, p.name));
  const choices = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const budgeted = choices.filter(([id]) => data?.budgets.some((b) => b.project_id === id));

  const revisions = (data?.budgets.filter((b) => b.project_id === projectId) ?? []).sort((a, b) => b.revision - a.revision);
  const draft = revisions.find((b) => b.status === 'draft') ?? null;
  const approved = data && projectId ? currentBudget(data.budgets, projectId) : null;
  const history = revisions.filter((b) => b.status === 'approved' && b.id !== approved?.id);
  const projectName = names.get(projectId) ?? '';

  async function revise(from: ProjectBudget) {
    setBusy(true); setError('');
    try {
      await pmApi.createBudget({
        project_id: from.project_id, project_name: projectName, scope: from.scope, start_date: from.start_date,
        target_date: from.target_date, contingency_percent: from.contingency_percent, lines: from.lines,
      });
      await reload();
    } catch (e) { setError(budgetError(e, 'Could not start a revision.')); }
    finally { setBusy(false); }
  }

  return <details id="project-budgets" className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm">
    <summary className="cursor-pointer text-sm font-semibold text-slate-900">Project budgets and cost rates</summary>
    {failed && <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-700">Budgets could not be loaded. After an update, run <code>php artisan migrate</code>. <button type="button" className="underline" onClick={() => void reload()}>Retry</button></p>}
    {!data && !failed && <p className="mt-3 text-xs text-slate-500">Loading budgets…</p>}
    {data && <div className="mt-3 space-y-4">
      <details className="rounded-lg bg-slate-50 p-3" open={data.rates.length === 0}>
        <summary className="cursor-pointer text-xs font-semibold text-slate-700">Cost rates ({data.rates.length} {data.rates.length === 1 ? 'person' : 'people'})</summary>
        <div className="mt-3"><CostRates data={data} onSaved={setData} /></div>
      </details>

      <QuoteWhatIf rates={data.rates} />

      {budgeted.length > 0 && <div>
        <ul className="divide-y divide-slate-100 border-y border-slate-200">{budgeted.map(([id, name]) => {
          const b = currentBudget(data.budgets, id);
          const used = projectUsage(data.usage, id, b?.start_date);
          const over = b ? isOver(b, used) : false;
          return <li key={id} className="grid grid-cols-1 gap-x-3 gap-y-0.5 py-2 text-sm sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            <span><button type="button" className="text-left font-medium text-indigo-700 hover:underline" onClick={() => openProject(id)}>{name}</button>{over && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">Over budget</span>}</span>
            <span><span className="text-xs text-slate-500">Approved </span>{b ? `${hoursText(b.approved_hours ?? 0)} · ${money(b.approved_amount ?? 0)}` : <span className="text-slate-400">draft only</span>}</span>
            <span><span className="text-xs text-slate-500">Used </span>{hoursText(used.hours)} · {money(used.cost)}</span>
            <span className={over ? 'font-semibold text-red-700' : ''}><span className="text-xs text-slate-500">Remaining </span>{b ? `${hoursText((b.approved_hours ?? 0) - used.hours)} · ${money((b.approved_amount ?? 0) - used.cost)}` : '—'}</span>
          </li>;
        })}</ul>
        <p className="mt-1 text-[11px] text-slate-500">Used means hours planned in weekly plans, not time logged. A carried-over assignment is counted once.</p>
      </div>}

      <label className="block text-xs font-medium text-slate-600 sm:max-w-sm">Business (Taskmandu project)
        <select className={box + ' mt-1'} value={projectId} onChange={(e) => openProject(e.target.value)}>
          <option value="">Choose a business to add or open its budget…</option>
          {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {notice && <p role="status" className="rounded-md bg-green-50 p-2 text-xs text-green-700">{notice}</p>}
      {error && <p role="alert" className="rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}

      {projectId && approved && <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm">
        <p><b>Approved: {hoursText(approved.approved_hours ?? 0)} · {money(approved.approved_amount ?? 0)}</b> <span className="text-xs text-slate-600">Revision {approved.revision} · {approved.approved_by} · {approved.approved_on}</span></p>
        {approved.approval_note && <p className="mt-1 text-xs text-slate-600">{approved.approval_note}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} onClick={() => printEstimate(projectName, approved, data.rates, approved)}>Print approved estimate</button>
          {!draft && <button type="button" className={btnSecondary} disabled={busy} onClick={() => void revise(approved)}>{busy ? 'Starting…' : 'Revise budget'}</button>}
        </div>
        {draft && <p className="mt-2 text-xs text-slate-600">The approved figures stay in force until the revision below is approved.</p>}
      </div>}

      {projectId && (draft || !approved) && <BudgetEditor key={`${projectId}-${version}`} data={data} projectId={projectId} projectName={projectName} draft={draft}
        onDirty={(value) => { dirty.current = value; if (value) setNotice(''); }}
        onChanged={async (change) => { await reload(); if (change === 'removed') { setVersion((v) => v + 1); setNotice('Budget updated.'); } }} />}

      {projectId && history.length > 0 && <div className="text-xs text-slate-600"><p className="font-semibold">Earlier revisions</p>
        <ul className="mt-1 space-y-1">{history.map((b) => <li key={b.id}>Revision {b.revision}: {hoursText(b.approved_hours ?? 0)} · {money(b.approved_amount ?? 0)} · {b.approved_by}, {b.approved_on} <button type="button" className="text-indigo-700 underline" onClick={() => printEstimate(projectName, b, data.rates, b)}>Print</button></li>)}</ul>
      </div>}
    </div>}
  </details>;
}
