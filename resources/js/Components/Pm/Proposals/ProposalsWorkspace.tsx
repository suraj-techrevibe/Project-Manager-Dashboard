import { useEffect, useMemo, useState } from 'react';
import { copyText } from '../Operations/PasteFill';
import { pmApi, type Proposal, type ProposalAction, type ProposalInput, type ProposalRole, type ProposalStatus } from '../../../lib/pmApi';
import type { PmBusiness } from '../../../types/pm';
import ProposalForm, { blankProposal } from './ProposalForm';
import ProposalDetail, { ApprovalChips } from './ProposalDetail';
import { Card, Donut, Kpi, Legend, StackedBars } from './charts';
import { PRIORITY, ROLE_LABEL, STATUS, STATUS_ORDER, TYPE_LABEL, awaiting, budgetOf, daysSince, daysToDecide, fmtDate, isOverdue, money, proposalAsText, today } from './meta';

const field = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-500';
type Filters = { q: string; statuses: ProposalStatus[]; business: string; type: string; priority: string; awaiting: 'all' | ProposalRole; due: 'all' | 'overdue' | 'week' | 'none'; sort: string };
const NO_FILTERS: Filters = { q: '', statuses: [], business: 'all', type: 'all', priority: 'all', awaiting: 'all', due: 'all', sort: 'updated' };

const toInput = (p: Proposal): ProposalInput => ({
  title: p.title, business_id: p.business_id, proposal_type: p.proposal_type, priority: p.priority, audience: p.audience, prepared_by: p.prepared_by ?? '',
  summary: p.summary ?? '', problem: p.problem ?? '', proposed_solution: p.proposed_solution ?? '', deliverables: p.deliverables ?? '',
  expected_benefit: p.expected_benefit ?? '', risks: p.risks ?? '', budget_amount: p.budget_amount && Number(p.budget_amount) > 0 ? String(Number(p.budget_amount)) : '',
  estimated_hours: p.estimated_hours != null ? String(p.estimated_hours) : '', start_date: p.start_date ?? '', target_date: p.target_date ?? '', decision_due: p.decision_due ?? '',
});
const errText = (e: unknown, fallback: string) => (e as any)?.response?.data?.message || fallback;

export default function ProposalsWorkspace() {
  const [items, setItems] = useState<Proposal[]>([]);
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'list' | 'report'>('list');
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [openId, setOpenId] = useState<number | null>(null);
  const [form, setForm] = useState<{ id: number | null; data: ProposalInput } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([pmApi.proposals(), pmApi.businesses()])
      .then(([p, b]) => { if (live) { setItems(p.data.proposals); setBusinesses(b.data.businesses); } })
      .catch(e => { if (live) setError(errText(e, 'Unable to load proposals.')); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const t = today();
  const filtered = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const week = new Date(); week.setDate(week.getDate() + 7); const soon = week.toLocaleDateString('en-CA');
    const list = items.filter(p => {
      if (q && !`${p.reference} ${p.title} ${p.summary ?? ''} ${p.business?.name ?? ''} ${p.prepared_by ?? ''}`.toLowerCase().includes(q)) return false;
      if (f.statuses.length && !f.statuses.includes(p.status)) return false;
      if (f.business !== 'all' && String(p.business_id ?? 'none') !== f.business) return false;
      if (f.type !== 'all' && p.proposal_type !== f.type) return false;
      if (f.priority !== 'all' && p.priority !== f.priority) return false;
      if (f.awaiting !== 'all' && !awaiting(p, f.awaiting)) return false;
      if (f.due === 'overdue' && !isOverdue(p, t)) return false;
      if (f.due === 'week' && !(p.status === 'submitted' && p.decision_due && p.decision_due >= t && p.decision_due <= soon)) return false;
      if (f.due === 'none' && p.decision_due) return false;
      return true;
    });
    const by: Record<string, (a: Proposal, b: Proposal) => number> = {
      updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
      due: (a, b) => (a.decision_due || '9999').localeCompare(b.decision_due || '9999'),
      priority: (a, b) => (PRIORITY[a.priority]?.rank ?? 9) - (PRIORITY[b.priority]?.rank ?? 9),
      budget: (a, b) => budgetOf(b) - budgetOf(a),
      waiting: (a, b) => daysSince(b.submitted_at) - daysSince(a.submitted_at),
    };
    return [...list].sort(by[f.sort] ?? by.updated);
  }, [items, f, t]);

  const counts = useMemo(() => Object.fromEntries(STATUS_ORDER.map(s => [s, items.filter(p => p.status === s).length])) as Record<ProposalStatus, number>, [items]);
  const filtering = JSON.stringify(f) !== JSON.stringify(NO_FILTERS);
  const open = items.find(p => p.id === openId) ?? null;
  const setFilter = <K extends keyof Filters>(k: K, v: Filters[K]) => setF(x => ({ ...x, [k]: v }));
  const toggleStatus = (s: ProposalStatus) => setF(x => ({ ...x, statuses: x.statuses.includes(s) ? x.statuses.filter(y => y !== s) : [...x.statuses, s] }));
  const replace = (p: Proposal) => setItems(list => (list.some(x => x.id === p.id) ? list.map(x => (x.id === p.id ? p : x)) : [p, ...list]));

  async function act(p: Proposal, a: ProposalAction): Promise<string | null> {
    try { const { data } = await pmApi.proposalAction(p.id, a); replace(data.proposal); setNotice(`${p.reference}: done.`); return null; }
    catch (e) { return errText(e, 'That did not work. Please try again.'); }
  }
  async function save(data: ProposalInput) {
    setSaving(true); setFormError('');
    try {
      const body = { ...data, budget_amount: data.budget_amount.trim(), estimated_hours: data.estimated_hours.trim() } as ProposalInput;
      const { data: res } = form?.id ? await pmApi.updateProposal(form.id, body) : await pmApi.createProposal(body);
      replace(res.proposal); setForm(null); setOpenId(res.proposal.id); setNotice(form?.id ? 'Proposal saved.' : 'Draft created. Review it, then submit.');
    } catch (e) { setFormError(errText(e, 'Unable to save the proposal.')); }
    finally { setSaving(false); }
  }
  async function remove(p: Proposal) {
    if (!window.confirm(`Delete ${p.reference} "${p.title}"? This cannot be undone.`)) return;
    try { await pmApi.deleteProposal(p.id); setItems(l => l.filter(x => x.id !== p.id)); setOpenId(null); setNotice('Proposal deleted.'); }
    catch (e) { setError(errText(e, 'Unable to delete the proposal.')); }
  }
  async function copy(p: Proposal) { setNotice((await copyText(proposalAsText(p))) ? 'Copied. Paste it into an email or chat.' : 'Could not copy. Select the text in the detail view instead.'); }

  // ---- report numbers (always for the filtered set) ----
  const stat = useMemo(() => {
    const sum = (s: ProposalStatus[]) => filtered.filter(p => s.includes(p.status)).reduce((n, p) => n + budgetOf(p), 0);
    const decided = filtered.map(daysToDecide).filter((n): n is number => n != null);
    const biz = new Map<string, Proposal[]>();
    filtered.forEach(p => { const k = p.business?.name ?? 'No business'; biz.set(k, [...(biz.get(k) ?? []), p]); });
    return {
      byStatus: STATUS_ORDER.map(s => ({ key: s, label: STATUS[s].label, hex: STATUS[s].hex, value: filtered.filter(p => p.status === s).length })),
      budgetByStatus: STATUS_ORDER.map(s => ({ key: s, label: STATUS[s].label, hex: STATUS[s].hex, value: sum([s]) })),
      byBusiness: [...biz.entries()].sort((a, b) => b[1].length - a[1].length).map(([label, ps]) => ({ label, segments: STATUS_ORDER.map(s => ({ key: s, label: STATUS[s].label, hex: STATUS[s].hex, value: ps.filter(p => p.status === s).length })) })),
      waiting: filtered.filter(p => p.status === 'submitted').sort((a, b) => daysSince(b.submitted_at) - daysSince(a.submitted_at)),
      awaitingBudget: sum(['submitted']), approvedBudget: sum(['approved']),
      avgDays: decided.length ? Math.round(decided.reduce((n, x) => n + x, 0) / decided.length) : null,
      overdue: filtered.filter(p => isOverdue(p, t)).length,
    };
  }, [filtered, t]);

  const filterSummary = [
    f.q && `search "${f.q}"`, f.statuses.length && f.statuses.map(s => STATUS[s].label).join(' / '),
    f.business !== 'all' && (businesses.find(b => String(b.id) === f.business)?.name ?? 'No business'), f.type !== 'all' && TYPE_LABEL[f.type],
    f.priority !== 'all' && `${PRIORITY[f.priority]?.label} priority`, f.awaiting !== 'all' && `waiting for ${ROLE_LABEL[f.awaiting]}`,
    f.due !== 'all' && { overdue: 'decision overdue', week: 'decision due this week', none: 'no decision date' }[f.due],
  ].filter(Boolean).join(' · ') || 'all proposals';

  const row = (p: Proposal) => <li key={p.id} className={`rounded-xl border border-l-8 border-slate-200 bg-white p-3 shadow-sm ${STATUS[p.status].border}`}>
    <div className="flex flex-wrap items-start gap-3">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(p.id)}>
        <div className="text-xs text-slate-500">{p.reference} · {p.business?.name ?? 'Company-wide'} · {TYPE_LABEL[p.proposal_type] ?? p.proposal_type}</div>
        <div className="font-semibold text-slate-900">{p.title}</div>
        {p.summary && <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{p.summary}</p>}
      </button>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <div className="flex flex-wrap justify-end gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status].badge}`}>{STATUS[p.status].label}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PRIORITY[p.priority]?.badge}`}>{PRIORITY[p.priority]?.label}</span>
        </div>
        {budgetOf(p) > 0 && <span className="text-sm font-bold text-slate-800">{money(budgetOf(p))}</span>}
      </div>
    </div>
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
      <ApprovalChips p={p} />
      {p.status === 'submitted' && <span className={isOverdue(p, t) ? 'font-semibold text-rose-600' : ''}>Waiting {daysSince(p.submitted_at)} day{daysSince(p.submitted_at) === 1 ? '' : 's'}{p.decision_due ? ` · decision by ${fmtDate(p.decision_due)}` : ''}{isOverdue(p, t) ? ' (overdue)' : ''}</span>}
      {p.status !== 'submitted' && p.decision_due && !p.decided_at && <span>Decision by {fmtDate(p.decision_due)}</span>}
      <span className="ml-auto flex gap-2">
        {['draft', 'changes_requested'].includes(p.status) && <button type="button" className="font-semibold text-indigo-700 hover:underline" onClick={() => void act(p, { action: 'submit' }).then(e => e && setError(e))}>{p.status === 'draft' ? 'Submit' : 'Re-submit'}</button>}
        <button type="button" className="font-semibold text-slate-700 hover:underline" onClick={() => setOpenId(p.id)}>{p.status === 'submitted' ? 'Record reply' : 'Open'}</button>
      </span>
    </div>
  </li>;

  return <div className="space-y-4">
    <style>{`@media print { body * { visibility: hidden !important; } #proposal-report, #proposal-report * { visibility: visible !important; } #proposal-report { position: absolute; left: 0; top: 0; width: 100%; } .no-print { display: none !important; } }`}</style>
    <div className="no-print flex flex-wrap items-center gap-2">
      <div className="mr-auto">
        <h2 className="text-lg font-bold text-slate-900">Proposals</h2>
        <p className="text-xs text-slate-500">Prepare proposals for the boss and business owners, record their replies, and track what is approved.</p>
      </div>
      <div role="tablist" className="flex overflow-hidden rounded-lg border border-slate-300 text-sm font-medium">
        {(['list', 'report'] as const).map(v => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 ${view === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{v === 'list' ? 'List' : 'Report'}</button>)}
      </div>
      {view === 'report' && <button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={() => window.print()}>Print / save as PDF</button>}
      <button type="button" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700" onClick={() => { setFormError(''); setForm({ id: null, data: blankProposal() }); }}>+ New proposal</button>
    </div>

    {error && <p role="alert" className="no-print rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="no-print rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

    <div className="no-print space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap gap-1.5">
        {STATUS_ORDER.map(s => <button key={s} type="button" aria-pressed={f.statuses.includes(s)} onClick={() => toggleStatus(s)}
          className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${f.statuses.includes(s) ? 'border-transparent text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
          style={f.statuses.includes(s) ? { background: STATUS[s].hex } : undefined}>{STATUS[s].label} <span className="opacity-80">{counts[s]}</span></button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <input className={field + ' min-w-[12rem] flex-1'} placeholder="Search title, summary, business, person" aria-label="Search proposals" value={f.q} onChange={e => setFilter('q', e.target.value)} />
        <select className={field} aria-label="Business" value={f.business} onChange={e => setFilter('business', e.target.value)}><option value="all">All businesses</option><option value="none">No business</option>{businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <select className={field} aria-label="Type" value={f.type} onChange={e => setFilter('type', e.target.value)}><option value="all">All types</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={field} aria-label="Priority" value={f.priority} onChange={e => setFilter('priority', e.target.value)}><option value="all">All priorities</option>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select className={field} aria-label="Waiting for" value={f.awaiting} onChange={e => setFilter('awaiting', e.target.value as Filters['awaiting'])}><option value="all">Waiting for anyone</option><option value="boss">Waiting for the boss</option><option value="business_owner">Waiting for the business owner</option></select>
        <select className={field} aria-label="Decision date" value={f.due} onChange={e => setFilter('due', e.target.value as Filters['due'])}><option value="all">Any decision date</option><option value="overdue">Decision overdue</option><option value="week">Due in 7 days</option><option value="none">No decision date</option></select>
        <select className={field} aria-label="Sort" value={f.sort} onChange={e => setFilter('sort', e.target.value)}><option value="updated">Recently updated</option><option value="due">Decision date</option><option value="priority">Priority</option><option value="budget">Budget, high to low</option><option value="waiting">Waiting longest</option></select>
        {filtering && <button type="button" className="text-sm font-semibold text-indigo-700 hover:underline" onClick={() => setF(NO_FILTERS)}>Clear filters</button>}
      </div>
      <p className="text-xs text-slate-500">Showing {filtered.length} of {items.length} proposals</p>
    </div>

    {loading ? <p className="text-sm text-slate-500">Loading proposals…</p> : view === 'list' ? (
      filtered.length ? <ul className="space-y-2.5">{filtered.map(row)}</ul>
        : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">{items.length ? 'No proposals match these filters.' : 'No proposals yet. Click "+ New proposal" to prepare the first one for the boss.'}</div>
    ) : (
      <div id="proposal-report" className="space-y-4 rounded-2xl bg-slate-50 p-4 print:bg-white">
        <header className="rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 p-5 text-white">
          <h3 className="text-xl font-bold">Proposals report</h3>
          <p className="mt-1 text-sm opacity-90">{filterSummary} · {filtered.length} proposal{filtered.length === 1 ? '' : 's'} · generated {fmtDate(t)}</p>
        </header>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Awaiting decision" value={stat.byStatus[1].value} sub={`${money(stat.awaitingBudget)} requested`} tone="bg-gradient-to-br from-indigo-500 to-indigo-700" />
          <Kpi label="Approved" value={stat.byStatus[3].value} sub={`${money(stat.approvedBudget)} approved`} tone="bg-gradient-to-br from-emerald-500 to-teal-600" />
          <Kpi label="Changes requested" value={stat.byStatus[2].value} sub={stat.overdue ? `${stat.overdue} decision${stat.overdue === 1 ? '' : 's'} overdue` : 'None overdue'} tone="bg-gradient-to-br from-amber-400 to-orange-500" />
          <Kpi label="Average time to decide" value={stat.avgDays == null ? '—' : `${stat.avgDays} day${stat.avgDays === 1 ? '' : 's'}`} sub={`${stat.byStatus[4].value} rejected · ${stat.byStatus[0].value} drafts`} tone="bg-gradient-to-br from-fuchsia-500 to-pink-600" />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Card title="Where proposals stand"><Donut slices={stat.byStatus} centre={String(filtered.length)} /></Card>
          <Card title="Budget by status"><StackedBars rows={stat.budgetByStatus.filter(s => s.value > 0).map(s => ({ label: s.label, segments: [s] }))} format={money} /></Card>
          <Card title="Proposals by business"><StackedBars rows={stat.byBusiness} /><Legend items={STATUS_ORDER.map(s => ({ label: STATUS[s].label, hex: STATUS[s].hex }))} /></Card>
          <Card title="Waiting for a decision (days)">
            {stat.waiting.length === 0 ? <p className="text-sm text-slate-500">Nothing is waiting for a reply.</p> : <ul className="space-y-2">
              {stat.waiting.map(p => { const d = daysSince(p.submitted_at); const max = Math.max(1, ...stat.waiting.map(x => daysSince(x.submitted_at)));
                return <li key={p.id}><div className="mb-0.5 flex justify-between text-xs"><span className="truncate font-medium text-slate-700">{p.title}</span><span className={isOverdue(p, t) ? 'font-semibold text-rose-600' : 'text-slate-500'}>{d}d{isOverdue(p, t) ? ' · overdue' : ''}</span></div>
                  <div className="h-3 rounded-full bg-slate-100"><div className="h-3 rounded-full" style={{ width: `${Math.max(4, (d / max) * 100)}%`, background: isOverdue(p, t) ? '#f43f5e' : '#6366f1' }} /></div></li>; })}
            </ul>}
          </Card>
        </div>
        <h4 className="pt-2 text-sm font-semibold text-slate-800">Proposals</h4>
        {filtered.length === 0 ? <p className="text-sm text-slate-500">No proposals match these filters.</p> : filtered.map(p => <article key={p.id} className={`rounded-2xl border border-l-8 border-slate-200 bg-white p-4 shadow-sm ${STATUS[p.status].border}`} style={{ breakInside: 'avoid' }}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><div className="text-xs text-slate-500">{p.reference} · {p.business?.name ?? 'Company-wide'} · {TYPE_LABEL[p.proposal_type] ?? p.proposal_type} · v{p.version}</div><h5 className="text-base font-bold text-slate-900">{p.title}</h5></div>
            <div className="flex gap-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status].badge}`}>{STATUS[p.status].label}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PRIORITY[p.priority]?.badge}`}>{PRIORITY[p.priority]?.label}</span></div>
          </div>
          {p.summary && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{p.summary}</p>}
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
            <div><dt className="text-slate-500">Budget</dt><dd className="font-semibold text-slate-900">{budgetOf(p) > 0 ? money(budgetOf(p)) : '—'}</dd></div>
            <div><dt className="text-slate-500">Hours</dt><dd className="font-semibold text-slate-900">{p.estimated_hours ?? '—'}</dd></div>
            <div><dt className="text-slate-500">Timeline</dt><dd className="font-semibold text-slate-900">{p.start_date || p.target_date ? `${fmtDate(p.start_date)} → ${fmtDate(p.target_date)}` : '—'}</dd></div>
            <div><dt className="text-slate-500">Decision by</dt><dd className={`font-semibold ${isOverdue(p, t) ? 'text-rose-600' : 'text-slate-900'}`}>{fmtDate(p.decision_due)}</dd></div>
          </dl>
          <div className="mt-3"><ApprovalChips p={p} /></div>
          {Object.entries(p.approvals).some(([, a]) => a?.comment) && <ul className="mt-2 space-y-1 text-xs text-slate-600">{p.audience.map(r => p.approvals[r]?.comment ? <li key={r}><b>{ROLE_LABEL[r]}{p.approvals[r]?.by ? ` (${p.approvals[r]?.by})` : ''}:</b> {p.approvals[r]?.comment}</li> : null)}</ul>}
        </article>)}
      </div>
    )}

    {open && <ProposalDetail proposal={open} onClose={() => setOpenId(null)} onAct={a => act(open, a)}
      onEdit={() => { setFormError(''); setForm({ id: open.id, data: toInput(open) }); }} onDelete={() => void remove(open)} onCopy={() => void copy(open)} />}
    {form && <ProposalForm key={form.id ?? 'new'} initial={form.data} title={form.id ? 'Edit proposal' : 'New proposal'} businesses={businesses} saving={saving} error={formError} onSave={d => void save(d)} onClose={() => setForm(null)} />}
  </div>;
}
