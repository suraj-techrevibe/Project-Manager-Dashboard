import { useEffect, useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import type { OperationsTodaySummary, WorkloadRow } from '@/types/pm';

type Item = { key: string; n: number; label: string; why: string; tab: string; urgent?: boolean };

/**
 * One list of everything that is waiting on the boss today, across Operations, planning, QA, meetings and tasks.
 * Counts come from data the Command center already has, plus two small lookups for plans awaiting approval.
 */
export default function NeedsYouList({ summary, workload, followupOpen, onNavigate }: {
  summary: OperationsTodaySummary;
  workload: WorkloadRow[];
  followupOpen: number;
  onNavigate: (tab: string) => void;
}) {
  const [opsApprovals, setOpsApprovals] = useState(0);
  const [opsChanges, setOpsChanges] = useState(0);
  const [weeklyApprovals, setWeeklyApprovals] = useState(0);

  useEffect(() => {
    let live = true;
    pmApi.operationPlans().then(({ data }) => {
      if (!live) return;
      setOpsApprovals(data.plans.filter((p) => p.status === 'submitted_for_approval').length);
      setOpsChanges(data.plans.filter((p) => p.status === 'changes_requested').length);
    }).catch(() => undefined);
    pmApi.weeklyPlans().then(({ data }) => {
      if (live) setWeeklyApprovals(data.plans.filter((p) => p.status === 'submitted_for_approval').length);
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const c = summary.counts;
  const overdue = workload.reduce((n, w) => n + (w.overdue ?? 0), 0);
  const blocked = workload.reduce((n, w) => n + (w.blocked ?? 0), 0);

  const items: Item[] = ([
    { key: 'weekly', n: weeklyApprovals, label: 'weekly plan awaiting your approval', why: 'Nothing is created in Taskmandu until you approve.', tab: 'weekly-plan', urgent: true },
    { key: 'opsplan', n: opsApprovals, label: 'operations plan awaiting approval', why: 'Submitted for your decision.', tab: 'operations', urgent: true },
    { key: 'opschanges', n: opsChanges, label: 'operations plan sent back for changes', why: 'Waiting on you to review the update.', tab: 'operations' },
    { key: 'req', n: c.requests_for_decision, label: 'client requests to decide', why: 'Approve, decline or ask for clarification.', tab: 'operations', urgent: true },
    { key: 'reqlate', n: c.overdue_requests, label: 'requests past their due date', why: 'Already late.', tab: 'operations', urgent: true },
    { key: 'ideas', n: c.ideas_for_review, label: 'ideas to review', why: 'Accept or park them.', tab: 'operations' },
    { key: 'qafail', n: summary.qa.failed, label: 'failed QA items', why: 'Developers need to fix these.', tab: 'qa', urgent: true },
    { key: 'qaretest', n: summary.qa.ready_for_retest, label: 'QA items ready to retest', why: 'Fixed and waiting for a second look.', tab: 'qa' },
    { key: 'overdue', n: overdue, label: 'overdue tasks across the team', why: 'Past due in Taskmandu.', tab: 'team', urgent: true },
    { key: 'blocked', n: blocked, label: 'blocked tasks', why: 'Someone is stuck and may need a decision.', tab: 'team' },
    { key: 'drafts', n: summary.meetings.draft_minutes, label: 'draft meeting minutes to finalise', why: 'Not yet shared as final.', tab: 'minutes' },
    { key: 'follow', n: followupOpen, label: 'meeting follow-up to review', why: 'Action items from recent meetings.', tab: 'minutes' },
  ] as Item[]).filter((i) => i.n > 0).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));

  const shown = items.slice(0, 8);

  return (
    <section id="needs-you" className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Needs you today</h2>
        <span className="text-xs text-slate-500">{items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} waiting` : 'All clear'}</span>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-500">Nothing is waiting on you right now.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {shown.map((i) => (
            <li key={i.key}>
              <button onClick={() => onNavigate(i.tab)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
                <span className={`min-w-[2rem] rounded-md px-2 py-0.5 text-center text-sm font-semibold tabular-nums ${i.urgent ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700'}`}>{i.n}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{i.label}</span>
                  <span className="block truncate text-xs text-slate-500">{i.why}</span>
                </span>
                <span className="text-xs font-medium text-indigo-700">Open →</span>
              </button>
            </li>
          ))}
          {items.length > shown.length && <li className="px-4 py-2 text-xs text-slate-500">And {items.length - shown.length} more, lower priority.</li>}
        </ul>
      )}
    </section>
  );
}
