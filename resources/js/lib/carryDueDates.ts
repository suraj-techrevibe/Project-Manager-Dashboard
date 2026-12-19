import type { Staff, Task } from './pmPlan';

export type CarryDue = { oldDue: string; newDue: string; fits: boolean };
export type CarryInput = { task_id: number; remaining_hours: number; review?: boolean };

const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const DEFAULT_HPD = 6;

const shift = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isSaturday = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay() === 6;

/**
 * Gives carried-over tasks a new due date inside the new plan period.
 * Tasks due before planStart, and tasks with no due date, are given one (never done/archived/cancelled ones); the rest keep their date.
 * Working days are Sunday to Friday. Each owner has hpd x util% hours a day, minus days `leave(ownerId, day)` says are off.
 * Per owner: priority (Critical first), then old due date, then id; a task is due the day its cumulative hours finish.
 * Review tasks (and 0 h tasks) take the owner's first working day. Tasks with no owner share one generic 6 h/day person.
 * Anything that does not fit is capped at planEnd with fits:false. Result is keyed by task id and holds only tasks that move.
 */
export function scheduleCarryDueDates({ carry, tasks, staff, planStart, planEnd, leave }: {
  carry: CarryInput[]; tasks: Task[]; staff: Staff[]; planStart: string; planEnd: string; leave: (ownerId: string, day: string) => boolean;
}): Record<number, CarryDue> {
  const out: Record<number, CarryDue> = {};
  const byOwner = new Map<string, { task: Task; item: CarryInput }[]>();
  carry.forEach((item) => {
    const task = tasks.find((t) => t.id === item.task_id);
    if (!task || ['done', 'archived', 'cancelled'].includes(task.st)) return;
    if (task.due && task.due >= planStart) return; // already due in the new week or later; an empty date is scheduled too
    const key = task.who || '';
    byOwner.set(key, [...(byOwner.get(key) ?? []), { task, item }]);
  });

  byOwner.forEach((rows, owner) => {
    const person = owner ? staff.find((s) => s.id === owner) : undefined;
    const hpd = person ? (person.hpd ?? DEFAULT_HPD) : DEFAULT_HPD;
    const capacity = owner && person ? Math.max(0, hpd * (person.util ?? 100) / 100) : DEFAULT_HPD;
    const worksOn = (day: string) => !isSaturday(day) && !(owner && leave(owner, day));
    const firstWorkingDay = () => { for (let d = planStart; d <= planEnd; d = shift(d, 1)) if (worksOn(d)) return d; return null; };

    rows.sort((a, b) => (PRIORITY_RANK[a.task.pri] ?? 2) - (PRIORITY_RANK[b.task.pri] ?? 2) || (a.task.due || '').localeCompare(b.task.due || '') || a.task.id - b.task.id);

    let day = planStart; let left = capacity; let full = false;
    rows.forEach(({ task, item }) => {
      const hours = item.review ? 0 : Math.max(0, Number(item.remaining_hours) || 0);
      if (hours === 0) { const d = firstWorkingDay(); out[task.id] = { oldDue: task.due, newDue: d ?? planEnd, fits: d !== null }; return; }
      let need = hours; let finished: string | null = null;
      while (!full && need > 1e-9) {
        if (day > planEnd || capacity <= 0) { full = true; break; }
        if (!worksOn(day) || left <= 1e-9) { day = shift(day, 1); left = capacity; continue; }
        const used = Math.min(left, need); left -= used; need -= used;
        if (need <= 1e-9) finished = day;
      }
      out[task.id] = finished ? { oldDue: task.due, newDue: finished, fits: true } : { oldDue: task.due, newDue: planEnd, fits: false };
    });
  });
  return out;
}
