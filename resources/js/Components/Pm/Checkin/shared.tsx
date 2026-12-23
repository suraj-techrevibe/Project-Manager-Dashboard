import { createContext, type ReactNode } from 'react';
import { Pill, type Tone } from '../ui/kit';
import type { CheckinItem, CheckinSource, CheckinSummary, CheckinTick } from '@/types/pmCheckin';

export const SOURCE_LABEL: Record<CheckinSource, string> = {
  task: 'Task', subtask: 'Sub-task', action: 'Action list', meeting: 'Meeting', investigation: 'Investigation',
  qa_review: 'QA', qa_issue: 'QA finding', request: 'Request',
};

export const LEVEL_TONE: Record<string, Tone> = { High: 'danger', Medium: 'warn', Low: 'ok' };

export const LevelBadge = ({ level, weight }: { level: string; weight?: number }) => (
  <Pill tone={LEVEL_TONE[level] ?? 'neutral'} title={weight !== undefined ? `Risk score ${weight}` : undefined}>{level}</Pill>
);

const REASON_TONE = (w: number): Tone => (w >= 3 ? 'danger' : w >= 2 ? 'warn' : 'neutral');

/** True when the item's status says it is waiting for review. */
export const isInReview = (item: CheckinItem) => !!item.detail && /review/i.test(item.detail);

/** Reason tags. "Awaiting verification" is the same fact as the In Review status badge, so it is not shown twice. */
export const ReasonTags = ({ item }: { item: CheckinItem }) => (
  <>{item.reasons.filter((r) => !(r.code === 'awaiting_verification' && isInReview(item))).map((r) => <Pill key={r.code} tone={REASON_TONE(r.weight)}>{r.label}</Pill>)}</>
);

export const SummaryLine = ({ summary }: { summary: CheckinSummary[] }) =>
  summary.length ? <span>{summary.map((s) => `${s.count > 1 ? `${s.count} ` : ''}${s.label}`).join(' · ')}</span> : <span className="text-slate-500">Nothing risky</span>;

export function ago(iso: string | null): string | null {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}

export function dueText(due: string | null): string | null {
  if (!due) return null;
  return new Date(due + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export type TickFn = (item: CheckinItem, patch: { discussed?: boolean; fixed?: boolean; note?: string | null }) => void;
export type TickMap = Record<string, CheckinTick | undefined>;
export type OpenFn = (ref: { project_id: string; task_id: string }) => void;
export type JumpFn = (view: 'team' | 'project', name: string) => void;

/** Clickable chip that jumps to the other view for this person / project. */
export function JumpChip({ children, onClick, tone = 'neutral' }: { children: ReactNode; onClick: () => void; tone?: Tone }) {
  const cls = tone === 'danger' ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
  return <button type="button" onClick={onClick} className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${cls}`}>{children}</button>;
}

const STATUS_TONE: [RegExp, Tone][] = [
  [/complet|done|passed|reviewed/i, 'ok'], [/block|fail|return/i, 'danger'], [/review|await|testing/i, 'info'],
  [/progress|working/i, 'brand'], [/wait/i, 'warn'],
];
/** True when the item's own status says it is finished. */
export const isFinished = (item: CheckinItem) => !!item.detail && /^(completed|done|passed|reviewed|cancelled)/i.test(item.detail.trim());

/** The item's current status (Completed, In Review, In Progress...) as a badge. */
export function StatusBadge({ item }: { item: CheckinItem }) {
  if (!item.detail || item.source === 'meeting') return null;
  const tone = STATUS_TONE.find(([re]) => re.test(item.detail!))?.[1] ?? 'neutral';
  return <Pill tone={tone} title="Current status">{item.detail}</Pill>;
}

/** Source filter groups: pick any combination. Nothing picked = everything. */
export const SOURCE_GROUPS: { key: string; label: string; sources: CheckinSource[] }[] = [
  { key: 'task', label: 'Tasks', sources: ['task', 'subtask'] },
  { key: 'action', label: 'Action items', sources: ['action'] },
  { key: 'qa', label: 'QA', sources: ['qa_review', 'qa_issue'] },
  { key: 'meeting', label: 'Meetings', sources: ['meeting'] },
  { key: 'investigation', label: 'Investigations', sources: ['investigation'] },
  { key: 'request', label: 'Requests', sources: ['request'] },
];
export type SortKey = 'risk' | 'due' | 'nudged';
export type CheckinFilter = { sources: string[]; reasons: string[]; statuses: string[] | null; projects: string[]; more: string[]; q: string; sort: SortKey; from: string; to: string; keepRisky: boolean };
export const EMPTY_FILTER: CheckinFilter = { sources: [], reasons: [], statuses: null, projects: [], more: [], q: '', sort: 'risk', from: '', to: '', keepRisky: true };
/** statuses === null is the default view: every status ticked except Completed. [] means any status, Completed included. */
export const isDefaultHidden = (status: string | null | undefined) => /^completed$/i.test((status ?? '').trim());
export const FilterContext = createContext<CheckinFilter>(EMPTY_FILTER);
/** Opens a non-task Check-in item (action, QA, meeting, request, investigation) in its edit popup. */
export const OpenItemContext = createContext<(item: CheckinItem) => void>(() => {});
export const MORE_OPTIONS = ['Has agreed note', 'Not discussed yet'];
export const SORT_LABEL: Record<SortKey, string> = { risk: 'Risk score', due: 'Due date', nudged: 'Longest since nudge / follow-up' };

/** True when any filter is set (the sort order is not a filter). */
export const filtering = (f: CheckinFilter) => f.sources.length + f.reasons.length + (f.statuses?.length ?? 0) + f.projects.length + f.more.length > 0 || f.q.trim() !== '' || f.from !== '' || f.to !== '';

/** Items that stay visible outside the chosen date range when "also show overdue and blocked" is on. */
const RANGE_KEEP = ['overdue', 'blocked', 'failed QA', 'request past due'];

export function passesFilter(item: CheckinItem, f: CheckinFilter, tick?: CheckinTick): boolean {
  if (f.sources.length && !SOURCE_GROUPS.some((g) => f.sources.includes(g.label) && g.sources.includes(item.source))) return false;
  if (f.reasons.length && !item.reasons.some((r) => f.reasons.includes(r.label))) return false;
  if (f.statuses === null ? isDefaultHidden(item.detail) : f.statuses.length > 0 && !f.statuses.includes(item.detail ?? '')) return false;
  if (f.projects.length && !(item.project && f.projects.includes(item.project))) return false;
  if (f.more.includes('Has agreed note') && !tick?.note) return false;
  if (f.more.includes('Not discussed yet') && tick?.discussed_at) return false;
  if (f.from || f.to) {
    const inRange = !!item.due && (!f.from || item.due >= f.from) && (!f.to || item.due <= f.to);
    const risky = item.reasons.some((r) => RANGE_KEEP.includes(r.label));
    if (!inRange && !(f.keepRisky && risky)) return false;
  }
  const q = f.q.trim().toLowerCase();
  return !q || `${item.title} ${item.project ?? ''} ${item.people.join(' ')} ${item.detail ?? ''}`.toLowerCase().includes(q);
}

/** Re-orders a list for the chosen sort. "risk" keeps the server order (weight, then oldest). */
export function sortItems(items: CheckinItem[], sort: SortKey): CheckinItem[] {
  if (sort === 'risk') return items;
  const last = (i: CheckinItem) => i.nudged_at ?? i.followed_up_at ?? '';
  return [...items].sort((a, b) => sort === 'due' ? (a.due ?? '9999').localeCompare(b.due ?? '9999') : last(a).localeCompare(last(b)));
}

/** "Working on": everything in progress, including items that are also listed under "Riskiest first". */
export const workingOn = (card: { risky: CheckinItem[]; in_progress: CheckinItem[] }): CheckinItem[] =>
  [...card.risky.filter((i) => i.detail?.toLowerCase() === 'in progress'), ...card.in_progress];
