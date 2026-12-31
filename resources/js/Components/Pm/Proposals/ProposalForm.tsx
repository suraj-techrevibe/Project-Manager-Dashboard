import { useRef, useState } from 'react';
import PopupForm from '../Operations/PopupForm';
import PasteFill from '../Operations/PasteFill';
import { PROPOSAL_TEMPLATE, fillProposalForm } from '../../../lib/planImport';
import type { ProposalInput, ProposalRole } from '../../../lib/pmApi';
import type { PmBusiness } from '../../../types/pm';
import { PRIORITY, ROLE_LABEL, TYPE_LABEL } from './meta';

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500';
const label = 'mb-1 block text-xs font-semibold text-slate-600';

export const blankProposal = (): ProposalInput => ({
  title: '', business_id: null, proposal_type: 'project', priority: 'medium', audience: ['boss'], prepared_by: '',
  summary: '', problem: '', proposed_solution: '', deliverables: '', expected_benefit: '', risks: '',
  budget_amount: '', estimated_hours: '', start_date: '', target_date: '', decision_due: '',
});

export default function ProposalForm({ initial, title, businesses, saving, error, onSave, onClose }: {
  initial: ProposalInput; title: string; businesses: PmBusiness[]; saving: boolean; error: string;
  onSave: (data: ProposalInput) => void; onClose: () => void;
}) {
  const [d, setD] = useState<ProposalInput>(initial);
  const [problem, setProblem] = useState('');
  const start = useRef(JSON.stringify(initial));
  const set = <K extends keyof ProposalInput>(k: K, v: ProposalInput[K]) => setD(x => ({ ...x, [k]: v }));
  const toggleRole = (r: ProposalRole) => set('audience', d.audience.includes(r) ? d.audience.filter(x => x !== r) : [...d.audience, r]);
  const save = () => {
    if (!d.title.trim()) return setProblem('Enter a title.');
    if (!d.audience.length) return setProblem('Choose who must approve it: the boss, the business owner, or both.');
    if (d.start_date && d.target_date && d.target_date < d.start_date) return setProblem('The target date is before the start date.');
    setProblem(''); onSave({ ...d, title: d.title.trim() });
  };
  const area = (k: keyof ProposalInput, name: string, rows: number, hint?: string) => <div className="md:col-span-2">
    <label className={label}>{name}</label>
    <textarea className={field} rows={rows} placeholder={hint} value={String(d[k] ?? '')} onChange={e => set(k, e.target.value as never)} />
  </div>;
  return <PopupForm title={title} dirty={JSON.stringify(d) !== start.current} saving={saving} error={problem || error} onSave={save} onClose={onClose}>
    <PasteFill template={PROPOSAL_TEMPLATE} onFill={text => {
      const r = fillProposalForm(text, businesses);
      setD(x => ({ ...x, ...(r.patch as Partial<ProposalInput>) }));
      return { filled: r.filled, warnings: r.warnings };
    }} />
    <div className="grid gap-3 md:grid-cols-2">
      <div className="md:col-span-2"><label className={label}>Title *</label><input className={field} value={d.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Customer portal for AD Consult" /></div>
      <div><label className={label}>Business</label>
        <select className={field} value={d.business_id ?? ''} onChange={e => set('business_id', e.target.value ? Number(e.target.value) : null)}>
          <option value="">No business (company-wide)</option>{businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></div>
      <div><label className={label}>Prepared by</label><input className={field} value={d.prepared_by} onChange={e => set('prepared_by', e.target.value)} /></div>
      <div><label className={label}>Type</label><select className={field} value={d.proposal_type} onChange={e => set('proposal_type', e.target.value)}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className={label}>Priority</label><select className={field} value={d.priority} onChange={e => set('priority', e.target.value)}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
      <div className="md:col-span-2">
        <span className={label}>Who must approve it? *</span>
        <div className="flex flex-wrap gap-4 text-sm text-slate-700">
          {(['boss', 'business_owner'] as ProposalRole[]).map(r => <label key={r} className="flex items-center gap-2"><input type="checkbox" checked={d.audience.includes(r)} onChange={() => toggleRole(r)} />{ROLE_LABEL[r]}</label>)}
        </div>
        <p className="mt-1 text-xs text-slate-500">If you choose both, the proposal is approved only when both have approved it.</p>
      </div>
      <div><label className={label}>Budget (AUD)</label><input className={field} inputMode="decimal" value={d.budget_amount} onChange={e => set('budget_amount', e.target.value)} placeholder="0" /></div>
      <div><label className={label}>Estimated hours</label><input className={field} inputMode="numeric" value={d.estimated_hours} onChange={e => set('estimated_hours', e.target.value)} placeholder="0" /></div>
      <div><label className={label}>Start</label><input type="date" className={field} value={d.start_date} onChange={e => set('start_date', e.target.value)} /></div>
      <div><label className={label}>Target finish</label><input type="date" className={field} value={d.target_date} onChange={e => set('target_date', e.target.value)} /></div>
      <div><label className={label}>Decision needed by</label><input type="date" className={field} value={d.decision_due} onChange={e => set('decision_due', e.target.value)} /></div>
      <div />
      {area('summary', 'Summary * (what the reader decides from)', 3, '2 to 4 sentences')}
      {area('problem', 'Problem / background', 4)}
      {area('proposed_solution', 'Proposed solution', 5)}
      {area('deliverables', 'Deliverables', 4, 'One per line')}
      {area('expected_benefit', 'Expected benefit', 3)}
      {area('risks', 'Risks, and what happens if nothing is done', 3)}
    </div>
  </PopupForm>;
}
