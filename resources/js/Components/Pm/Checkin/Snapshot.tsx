import { StatTile } from '../ui/kit';
import type { CheckinPerson, CheckinProject } from '@/types/pmCheckin';

export function TeamSnapshot({ s }: { s: CheckinPerson['snapshot'] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <StatTile label="Open" value={s.open} />
      <StatTile label="Overdue" value={s.overdue} tone={s.overdue ? 'danger' : 'neutral'} />
      <StatTile label="Blocked" value={s.blocked} tone={s.blocked ? 'warn' : 'neutral'} />
      <StatTile label="Due in 2 days" value={s.due_soon} />
      <StatTile label="No estimate" value={s.no_estimate} tone={s.no_estimate ? 'warn' : 'neutral'} />
      <StatTile label="Hours due this week" value={`${s.week_hours} / ${s.capacity}`} hint={s.over_hours > 0 ? `${s.over_hours} h over capacity` : 'within capacity'} tone={s.over_hours > 0 ? 'danger' : 'ok'} />
    </div>
  );
}

export function ProjectSnapshot({ s }: { s: CheckinProject['snapshot'] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <StatTile label="Done" value={`${s.done} / ${s.total}`} hint="tasks completed" tone="ok" />
      <StatTile label="Open" value={s.open} />
      <StatTile label="Overdue" value={s.overdue} tone={s.overdue ? 'danger' : 'neutral'} />
      <StatTile label="Blocked" value={s.blocked} tone={s.blocked ? 'warn' : 'neutral'} />
      <StatTile label="Due in 2 days" value={s.due_soon} />
      <StatTile label="Unassigned" value={s.unassigned} tone={s.unassigned ? 'warn' : 'neutral'} />
    </div>
  );
}
