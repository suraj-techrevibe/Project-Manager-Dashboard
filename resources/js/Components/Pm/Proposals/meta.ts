import type { Proposal, ProposalRole, ProposalStatus } from '../../../lib/pmApi';

export const STATUS_ORDER: ProposalStatus[] = ['draft', 'submitted', 'changes_requested', 'approved', 'rejected', 'withdrawn'];
export const STATUS: Record<ProposalStatus, { label: string; hex: string; badge: string; border: string }> = {
  draft: { label: 'Draft', hex: '#64748b', badge: 'bg-slate-100 text-slate-700', border: 'border-l-slate-400' },
  submitted: { label: 'Awaiting decision', hex: '#4f46e5', badge: 'bg-indigo-100 text-indigo-700', border: 'border-l-indigo-500' },
  changes_requested: { label: 'Changes requested', hex: '#f59e0b', badge: 'bg-amber-100 text-amber-800', border: 'border-l-amber-500' },
  approved: { label: 'Approved', hex: '#10b981', badge: 'bg-emerald-100 text-emerald-700', border: 'border-l-emerald-500' },
  rejected: { label: 'Rejected', hex: '#f43f5e', badge: 'bg-rose-100 text-rose-700', border: 'border-l-rose-500' },
  withdrawn: { label: 'Withdrawn', hex: '#94a3b8', badge: 'bg-slate-100 text-slate-500', border: 'border-l-slate-300' },
};
export const TYPE_LABEL: Record<string, string> = { project: 'Project', feature: 'Feature', budget: 'Budget', hiring: 'Hiring', process: 'Process', marketing: 'Marketing', other: 'Other' };
export const PRIORITY: Record<string, { label: string; badge: string; rank: number }> = {
  urgent: { label: 'Urgent', badge: 'bg-rose-100 text-rose-700', rank: 0 },
  high: { label: 'High', badge: 'bg-orange-100 text-orange-700', rank: 1 },
  medium: { label: 'Medium', badge: 'bg-sky-100 text-sky-700', rank: 2 },
  low: { label: 'Low', badge: 'bg-slate-100 text-slate-600', rank: 3 },
};
export const ROLE_LABEL: Record<ProposalRole, string> = { boss: 'Boss', business_owner: 'Business owner' };
export const APPROVAL_STYLE: Record<string, { label: string; badge: string }> = {
  pending: { label: 'Waiting', badge: 'bg-slate-100 text-slate-600' },
  approved: { label: 'Approved', badge: 'bg-emerald-100 text-emerald-700' },
  changes_requested: { label: 'Wants changes', badge: 'bg-amber-100 text-amber-800' },
  rejected: { label: 'Rejected', badge: 'bg-rose-100 text-rose-700' },
};
export const ACTION_LABEL: Record<string, string> = {
  submit: 'Submitted for review', resubmit: 'Re-submitted with changes', approve: 'Approved', request_changes: 'Asked for changes', reject: 'Rejected',
  comment: 'Comment', withdraw: 'Withdrawn', reopen: 'Reopened as a draft',
};

export const today = () => new Date().toLocaleDateString('en-CA');
export const budgetOf = (p: Proposal) => Number(p.budget_amount || 0);
export const money = (n: number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(n);
export const fmtDate = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const daysSince = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : 0);
export const isOverdue = (p: Proposal, t: string) => p.status === 'submitted' && !!p.decision_due && p.decision_due < t;
export const awaiting = (p: Proposal, role: ProposalRole) => p.status === 'submitted' && p.audience.includes(role) && (p.approvals[role]?.state ?? 'pending') === 'pending';
export const daysToDecide = (p: Proposal) => (p.submitted_at && p.decided_at ? Math.max(0, Math.round((new Date(p.decided_at).getTime() - new Date(p.submitted_at).getTime()) / 86400000)) : null);

/** The proposal as plain text, ready to paste into an email or a chat message to the boss or owner. */
export function proposalAsText(p: Proposal): string {
  const line = (label: string, v?: string | null) => (v && v.trim() ? `\n${label}\n${v.trim()}\n` : '');
  const facts = [
    p.business?.name && `Business: ${p.business.name}`, `Type: ${TYPE_LABEL[p.proposal_type] ?? p.proposal_type}`, `Priority: ${PRIORITY[p.priority]?.label ?? p.priority}`,
    budgetOf(p) > 0 && `Budget: ${money(budgetOf(p))}`, p.estimated_hours != null && `Estimated hours: ${p.estimated_hours}`,
    (p.start_date || p.target_date) && `Timeline: ${fmtDate(p.start_date)} to ${fmtDate(p.target_date)}`, p.decision_due && `Decision needed by: ${fmtDate(p.decision_due)}`,
    p.prepared_by && `Prepared by: ${p.prepared_by}`,
  ].filter(Boolean).join('\n');
  return `PROPOSAL ${p.reference ?? ''} - ${p.title}\n${facts}\n${line('SUMMARY', p.summary)}${line('PROBLEM', p.problem)}${line('PROPOSED SOLUTION', p.proposed_solution)}${line('DELIVERABLES', p.deliverables)}${line('EXPECTED BENEFIT', p.expected_benefit)}${line('RISKS', p.risks)}\nPlease reply with: Approve, Request changes (say what), or Reject (say why).`.trim();
}
