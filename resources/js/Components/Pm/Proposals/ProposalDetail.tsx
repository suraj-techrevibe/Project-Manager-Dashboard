import { useState } from 'react';
import Modal from '@/Components/Modal';
import type { Proposal, ProposalAction, ProposalRole } from '../../../lib/pmApi';
import { ACTION_LABEL, APPROVAL_STYLE, PRIORITY, ROLE_LABEL, STATUS, TYPE_LABEL, awaiting, budgetOf, fmtDate, isOverdue, money, today } from './meta';

const btn = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500';

function Section({ title, text }: { title: string; text?: string | null }) {
  if (!text || !text.trim()) return null;
  return <div><h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h5><p className="whitespace-pre-wrap text-sm text-slate-800">{text}</p></div>;
}

export function ApprovalChips({ p }: { p: Proposal }) {
  return <div className="flex flex-wrap gap-1.5">
    {p.audience.map(r => { const a = p.approvals[r]; const st = APPROVAL_STYLE[a?.state ?? 'pending'];
      return <span key={r} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.badge}`} title={a?.comment || undefined}>{ROLE_LABEL[r]}: {st.label}</span>; })}
  </div>;
}

export default function ProposalDetail({ proposal: p, onClose, onAct, onEdit, onDelete, onCopy }: {
  proposal: Proposal; onClose: () => void; onAct: (a: ProposalAction) => Promise<string | null>; onEdit: () => void; onDelete: () => void; onCopy: () => void;
}) {
  const roles = p.audience.filter(r => awaiting(p, r));
  const [role, setRole] = useState<ProposalRole | ''>('');
  const [who, setWho] = useState('');
  const [comment, setComment] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const deciding = (role || roles[0] || p.audience[0]) as ProposalRole;
  const run = async (a: ProposalAction, clear = false) => {
    setBusy(true); setErr('');
    const e = await onAct(a); setBusy(false);
    if (e) setErr(e); else if (clear) { setComment(''); }
  };
  const t = today();
  const fact = (k: string, v: string) => <div><dt className="text-xs text-slate-500">{k}</dt><dd className="text-sm font-semibold text-slate-900">{v}</dd></div>;
  return <Modal show maxWidth="xl" onClose={onClose}>
    <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[85dvh] flex-col">
      <div className={`border-l-8 ${STATUS[p.status].border} flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4`}>
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500">{p.reference} · version {p.version}{p.business?.name ? ` · ${p.business.name}` : ''}</div>
          <h3 className="text-lg font-bold text-slate-900">{p.title}</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status].badge}`}>{STATUS[p.status].label}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PRIORITY[p.priority]?.badge}`}>{PRIORITY[p.priority]?.label}</span>
            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700">{TYPE_LABEL[p.proposal_type] ?? p.proposal_type}</span>
            {isOverdue(p, t) && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white">Decision overdue</span>}
          </div>
        </div>
        <button type="button" aria-label="Close" className="px-2 text-xl leading-none text-slate-400 hover:text-slate-700" onClick={onClose}>×</button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <ApprovalChips p={p} />
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 md:grid-cols-4">
          {fact('Budget', budgetOf(p) > 0 ? money(budgetOf(p)) : '—')}
          {fact('Estimated hours', p.estimated_hours != null ? String(p.estimated_hours) : '—')}
          {fact('Timeline', p.start_date || p.target_date ? `${fmtDate(p.start_date)} → ${fmtDate(p.target_date)}` : '—')}
          {fact('Decision needed by', fmtDate(p.decision_due))}
          {fact('Prepared by', p.prepared_by || '—')}
          {fact('Submitted', fmtDate(p.submitted_at))}
          {fact('Decided', fmtDate(p.decided_at))}
        </dl>
        <Section title="Summary" text={p.summary} />
        <Section title="Problem / background" text={p.problem} />
        <Section title="Proposed solution" text={p.proposed_solution} />
        <Section title="Deliverables" text={p.deliverables} />
        <Section title="Expected benefit" text={p.expected_benefit} />
        <Section title="Risks" text={p.risks} />

        {p.status === 'submitted' && <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
          <h5 className="mb-2 text-sm font-semibold text-indigo-900">Record the reply you received</h5>
          <div className="grid gap-2 md:grid-cols-2">
            <select className={field} aria-label="Who replied" value={deciding} onChange={e => setRole(e.target.value as ProposalRole)}>
              {p.audience.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}{(p.approvals[r]?.state ?? 'pending') === 'pending' ? '' : ` (${APPROVAL_STYLE[p.approvals[r]!.state].label})`}</option>)}
            </select>
            <input className={field} placeholder="Name of the person (optional)" value={who} onChange={e => setWho(e.target.value)} />
            <textarea className={field + ' md:col-span-2'} rows={2} placeholder="Their comment (needed for Request changes and Reject)" value={comment} onChange={e => setComment(e.target.value)} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50" onClick={() => void run({ action: 'approve', role: deciding, actor_name: who || undefined, comment: comment || undefined }, true)}>Approve</button>
            <button type="button" disabled={busy} className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50" onClick={() => void run({ action: 'request_changes', role: deciding, actor_name: who || undefined, comment }, true)}>Request changes</button>
            <button type="button" disabled={busy} className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50" onClick={() => { if (window.confirm('Record a rejection? You can reopen it later as a draft.')) void run({ action: 'reject', role: deciding, actor_name: who || undefined, comment }, true); }}>Reject</button>
          </div>
          {roles.length === 0 && <p className="mt-2 text-xs text-slate-500">Everyone has replied. You can still record a changed reply.</p>}
        </div>}

        <div>
          <h5 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Decision trail</h5>
          {p.reviews.length === 0 ? <p className="text-sm text-slate-500">Nothing yet.</p> : <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
            {[...p.reviews].reverse().map(r => <li key={r.id} className="relative text-sm">
              <span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-500" />
              <div className="font-semibold text-slate-800">{ACTION_LABEL[r.action] ?? r.action}<span className="font-normal text-slate-500"> · {r.actor_role === 'pm' ? 'PM' : ROLE_LABEL[r.actor_role]}{r.actor_name ? ` (${r.actor_name})` : ''} · v{r.version} · {fmtDate(r.created_at)}</span></div>
              {r.comment && <p className="whitespace-pre-wrap text-slate-700">{r.comment}</p>}
            </li>)}
          </ol>}
        </div>
        <div className="flex gap-2">
          <input className={field} placeholder="Add a note to the trail (for example, what was agreed on a call)" aria-label="Add a note" value={note} onChange={e => setNote(e.target.value)} />
          <button type="button" className={btn} disabled={busy || !note.trim()} onClick={async () => { setBusy(true); setErr(''); const e = await onAct({ action: 'comment', comment: note }); setBusy(false); if (e) setErr(e); else setNote(''); }}>Add</button>
        </div>
        {err && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-3">
        {['draft', 'changes_requested'].includes(p.status) && <>
          <button type="button" disabled={busy} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50" onClick={() => void run({ action: 'submit' })}>{p.status === 'draft' ? 'Submit for review' : 'Re-submit for review'}</button>
          <button type="button" className={btn} onClick={onEdit}>Edit</button>
        </>}
        {['draft', 'submitted', 'changes_requested'].includes(p.status) && <button type="button" disabled={busy} className={btn} onClick={() => { if (window.confirm('Withdraw this proposal?')) void run({ action: 'withdraw' }); }}>Withdraw</button>}
        {['rejected', 'withdrawn'].includes(p.status) && <button type="button" disabled={busy} className={btn} onClick={() => void run({ action: 'reopen' })}>Reopen as draft</button>}
        <button type="button" className={btn} onClick={onCopy}>Copy as message</button>
        {p.status !== 'approved' && <button type="button" className="ml-auto rounded-lg px-3 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50" onClick={onDelete}>Delete</button>}
      </div>
    </div>
  </Modal>;
}
