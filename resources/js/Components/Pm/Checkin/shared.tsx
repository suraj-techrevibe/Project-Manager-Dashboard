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
export type CheckinFilter = { groups: Set<string>; q: string };
export const FilterContext = createContext<CheckinFilter>({ groups: new Set(), q: '' });
export const filtering = (f: CheckinFilter) => f.groups.size > 0 || f.q.trim() !== '';
export function passesFilter(item: CheckinItem, f: CheckinFilter): boolean {
  if (f.groups.size && !SOURCE_GROUPS.some((g) => f.groups.has(g.key) && g.sources.includes(item.source))) return false;
  const q = f.q.trim().toLowerCase();
  return !q || `${item.title} ${item.project ?? ''} ${item.people.join(' ')} ${item.detail ?? ''}`.toLowerCase().includes(q);
}
