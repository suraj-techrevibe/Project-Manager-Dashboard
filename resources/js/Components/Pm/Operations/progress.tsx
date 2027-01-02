/** Progress and health for goals and plans, worked out from checklist ticks. */
import type { PmOperationCheck, PmOperationGoal, PmOperationPlan, PmOperationTask, PmRoadmapItem } from '../../../types/pm';

export type Health = 'done' | 'on_track' | 'at_risk' | 'off_track';
export type Summary = { done: number; total: number; percent: number; health: Health | null; reason: string };

/** How far behind the calendar (in percentage points) before a label changes. */
const AT_RISK_GAP = 10;
const OFF_TRACK_GAP = 25;

/** A task with no saved checklist uses its description lines, or its title. Must match checklistOf() in the controller. */
export function checklistOf(task: PmOperationTask | null | undefined): PmOperationCheck[] {
  if (!task || typeof task !== 'object') return [];
  if (Array.isArray(task.checklist) && task.checklist.length) {
    return task.checklist
      .filter((item): item is PmOperationCheck => Boolean(item) && typeof item.text === 'string')
      .map((item) => ({ text: item.text, done: Boolean(item.done) }));
  }
  const lines = (typeof task.description === 'string' ? task.description : '')
    .split(/\\r\\n|\\r|\\n/).map((l) => l.trim().replace(/^[-*•]\\s*/, '').trim()).filter(Boolean);
  const title = typeof task.title === 'string' ? task.title.trim() : '';
  return (lines.length ? lines : (title ? [title] : [])).map((text) => ({ text, done: false }));
}

/** Keeps a line's tick while the checklist box is being edited. */
export function editChecklist(previous: PmOperationCheck[], value: string): PmOperationCheck[] {
  const ticked = new Set(previous.filter((c) => c.done).map((c) => c.text.trim()));
  return value.split('\\n').map((text) => ({ text, done: ticked.has(text.trim()) }));
}

const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/** A plan with tasks counts checklist items; a plan with only milestones counts those. */
function counts(plan: PmOperationPlan): boolean[] {
  const tasks = Array.isArray(plan.proposed_tasks) ? plan.proposed_tasks : [];
  return tasks.length
    ? tasks.flatMap((task) => checklistOf(task).map((check) => check.done))
    : (Array.isArray(plan.timeline) ? plan.timeline : []).map((m) => Boolean(m?.done));
}

function summarise(ticks: boolean[], start: string | null, target: string | null, lateTasks: number, closed: 'done' | 'cancelled' | null): Summary {
  const total = ticks.length;
  const done = ticks.filter(Boolean).length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const make = (health: Health | null, reason: string): Summary => ({ done, total, percent, health, reason });

  if (closed === 'cancelled') return make(null, '');
  if (closed === 'done' || (total > 0 && done === total)) return make('done', 'Finished');
  if (!total) return make(null, 'No checklist yet');
  const today = localToday();
  if (target && target < today) return make('off_track', `${days(target, today)} day(s) past the target date`);
  if (!target) return lateTasks ? make('at_risk', `${lateTasks} task(s) past due`) : make(null, 'No target date');

  const left = days(today, target);
  const span = start ? days(start, target) : 0;
  const used = span > 0 ? Math.round(Math.min(1, Math.max(0, days(start as string, today) / span)) * 100) : left === 0 ? 100 : 0;
  const reason = `${percent}% done, ${used}% of time used, ${left} day(s) left`;
  if (used - percent > OFF_TRACK_GAP) return make('off_track', reason);
  if (lateTasks) return make('at_risk', `${lateTasks} task(s) past due, ${left} day(s) left`);
  return make(used - percent > AT_RISK_GAP ? 'at_risk' : 'on_track', reason);
}

const late = (plan: PmOperationPlan) => (Array.isArray(plan.proposed_tasks) ? plan.proposed_tasks : [])
  .filter((task) => Boolean(task?.due_date) && (task.due_date as string) < localToday() && checklistOf(task).some((check) => !check.done)).length;

export function planSummary(plan: PmOperationPlan, goal: PmOperationGoal | null): Summary {
  const dates = plan.timeline.map((m) => m.date).filter(Boolean).sort() as string[];
  const target = goal?.target_date ?? dates[dates.length - 1] ?? null;
  const closed = plan.status === 'completed' ? 'done' : ['rejected', 'archived'].includes(plan.status) ? 'cancelled' : null;
  return summarise(counts(plan), goal?.start_date ?? plan.created_at?.slice(0, 10) ?? null, target, late(plan), closed);
}

export function goalSummary(goal: PmOperationGoal, plans: PmOperationPlan[]): Summary {
  const own = plans.filter((p) => p.goal_id === goal.id && !['rejected', 'archived'].includes(p.status));
  const closed = goal.status === 'completed' ? 'done' : goal.status === 'cancelled' ? 'cancelled' : null;
  return summarise(own.flatMap(counts), goal.start_date ?? goal.created_at?.slice(0, 10) ?? null, goal.target_date, own.reduce((n, p) => n + late(p), 0), closed);
}

const tones: Record<Health, { pill: string; bar: string; text: string }> = {
  done: { pill: 'bg-emerald-100 text-emerald-800', bar: 'bg-emerald-600', text: 'Done' },
  on_track: { pill: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500', text: 'On track' },
  at_risk: { pill: 'bg-amber-100 text-amber-800', bar: 'bg-amber-500', text: 'At risk' },
  off_track: { pill: 'bg-rose-100 text-rose-700', bar: 'bg-rose-500', text: 'Off track' },
};

export function HealthPill({ summary }: { summary: Summary }) {
  if (!summary.health) return summary.reason ? <span className="text-xs text-slate-500">{summary.reason}</span> : null;
  return <span title={summary.reason} className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${tones[summary.health].pill}`}>● {tones[summary.health].text}</span>;
}

export function ProgressBar({ summary, colorful = false }: { summary: Summary; colorful?: boolean }) {
  if (!summary.total) return null;
  const colorfulFill = summary.health === 'off_track'
    ? 'bg-gradient-to-r from-rose-500 via-orange-400 to-amber-400'
    : summary.health === 'at_risk'
      ? 'bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-300'
      : summary.health === 'done'
        ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400'
        : 'bg-gradient-to-r from-emerald-400 via-cyan-400 to-indigo-400';
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <div role="progressbar" aria-label="Goal completion" aria-valuenow={summary.percent} aria-valuemin={0} aria-valuemax={100} className={`h-2.5 min-w-[8rem] flex-1 overflow-hidden rounded-full border border-white/70 shadow-inner ${colorful ? 'bg-gradient-to-r from-slate-200 via-indigo-100 to-amber-100' : 'bg-slate-200'}`}>
      <div className={`h-full rounded-full transition-all duration-500 ${colorful ? colorfulFill : summary.health ? tones[summary.health].bar : 'bg-indigo-500'}`} style={{ width: `${summary.percent}%` }}/>
    </div>
    <span className="text-xs font-semibold text-slate-700">{summary.percent}% · {summary.done}/{summary.total}</span>
    {summary.health && summary.health !== 'done' && <span className="text-xs text-slate-500">{summary.reason}</span>}
  </div>;
}

/* ---- Strategic roadmap: visible roadmap task records are the single source of progress. ---- */

/** Completed and, for a Taskmandu task, passed QA. Must match PlanCompletion::itemFinished(). */
export const itemFinished = (m: PmRoadmapItem) => m.status === 'completed' && (!m.task || m.task.qa_passed !== false);
export const awaitingQa = (items: PmRoadmapItem[]) => items.filter((m) => m.status === 'completed' && !itemFinished(m)).length;

const liveItems = (plan: PmOperationPlan) => (plan.roadmap_items ?? []).filter((m) => m.status !== 'cancelled');
const lateItems = (items: PmRoadmapItem[]) => items.filter((m) => m.status !== 'completed' && m.target_date && m.target_date < localToday()).length;

/** Work that has not started yet is neither on track nor late. */
function upcoming(summary: Summary, start: string | null): Summary {
  if (!start || start <= localToday() || summary.done > 0 || !summary.total) return summary;
  return { ...summary, health: null, reason: `Starts ${shortDate(start)}` };
}

export const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

export function roadmapPlanSummary(plan: PmOperationPlan): Summary {
  const items = liveItems(plan);
  const ticks = items.map(itemFinished);
  const dates = items.map((m) => m.target_date).filter(Boolean).sort() as string[];
  const start = plan.start_date ?? plan.created_at?.slice(0, 10) ?? null;
  const target = plan.target_date ?? dates[dates.length - 1] ?? plan.goal?.target_date ?? null;
  const closed = plan.status === 'completed' ? 'done' : ['rejected', 'archived'].includes(plan.status) ? 'cancelled' : null;
  return upcoming(summarise(ticks, start, target, lateItems(items), closed), start);
}

/** A goal counts the milestones tagged to it, plus the checklists of plans that have it as primary goal. */
export function roadmapGoalSummary(goal: PmOperationGoal, plans: PmOperationPlan[]): Summary {
  const open = plans.filter((p) => !['rejected', 'archived'].includes(p.status));
  const items = open.flatMap(liveItems).filter((m) => m.goal_id === goal.id);
  const ticks = items.map(itemFinished);
  const closed = goal.status === 'completed' ? 'done' : goal.status === 'cancelled' ? 'cancelled' : null;
  const summary = summarise(ticks, goal.start_date ?? goal.created_at?.slice(0, 10) ?? null, goal.target_date, lateItems(items), closed);
  if (!summary.total && !closed) return { ...summary, health: null, reason: 'No tasks linked' };
  return upcoming(summary, goal.start_date);
}
