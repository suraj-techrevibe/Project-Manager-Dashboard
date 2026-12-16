import { StatTile } from '../ui/kit';
import type { CheckinItem, CheckinPerson, CheckinProject } from '@/types/pmCheckin';

/** Which tile is selected; clicking it shows exactly its items below. */
export type TileKey = 'open' | 'in_qa' | 'overdue' | 'blocked' | 'due_soon' | 'no_estimate' | 'week' | 'unassigned';
export type TilePick = { active: TileKey | null; onPick: (k: TileKey | null) => void };

export const TILE_LABEL: Record<TileKey, string> = {
  open: 'Open items', in_qa: 'In QA', overdue: 'Overdue', blocked: 'Blocked', due_soon: 'Due in 2 days', no_estimate: 'No estimate', week: 'Due this week (hours)', unassigned: 'Unassigned',
};

const isWork = (i: CheckinItem) => i.source === 'task' || i.source === 'subtask';
const has = (i: CheckinItem, code: string) => i.reasons.some((r) => r.code === code);
/** Sunday of the current week, as Y-m-d (the dashboard counts "this week" up to Sunday). */
function weekEnd(): string {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The items a tile stands for, taken from the same lists the page shows. */
export function itemsForTile(key: TileKey, all: CheckinItem[]): CheckinItem[] {
  switch (key) {
    case 'open': return all.filter(isWork);
    case 'in_qa': return all.filter((i) => isWork(i) && i.status === 'qa');
    case 'overdue': return all.filter((i) => has(i, 'overdue'));
    case 'blocked': return all.filter((i) => has(i, 'blocked'));
    case 'due_soon': return all.filter((i) => has(i, 'due_soon'));
    case 'no_estimate': return all.filter((i) => has(i, 'no_estimate'));
    case 'unassigned': return all.filter((i) => has(i, 'unassigned'));
    case 'week': { const end = weekEnd(); return all.filter((i) => i.source === 'task' && i.status !== 'qa' && !!i.due && i.due <= end); }
  }
}

export function TeamSnapshot({ s, pick }: { s: CheckinPerson['snapshot']; pick: TilePick }) {
  const t = (key: TileKey) => ({ active: pick.active === key, onClick: () => pick.onPick(pick.active === key ? null : key) });
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
      <StatTile label="Open" value={s.open} {...t('open')} />
      <StatTile label="In QA" value={s.in_qa} hint="with QA, not overdue" {...t('in_qa')} />
      <StatTile label="Overdue" value={s.overdue} tone={s.overdue ? 'danger' : 'neutral'} {...t('overdue')} />
      <StatTile label="Blocked" value={s.blocked} tone={s.blocked ? 'warn' : 'neutral'} {...t('blocked')} />
      <StatTile label="Due in 2 days" value={s.due_soon} {...t('due_soon')} />
      <StatTile label="No estimate" value={s.no_estimate} tone={s.no_estimate ? 'warn' : 'neutral'} {...t('no_estimate')} />
      <StatTile label="Hours due this week" value={`${s.week_hours} / ${s.capacity}`} hint={s.over_hours > 0 ? `${s.over_hours} h over capacity` : 'within capacity'} tone={s.over_hours > 0 ? 'danger' : 'ok'} {...t('week')} />
    </div>
  );
}

export function ProjectSnapshot({ s, pick }: { s: CheckinProject['snapshot']; pick: TilePick }) {
  const t = (key: TileKey) => ({ active: pick.active === key, onClick: () => pick.onPick(pick.active === key ? null : key) });
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <StatTile label="Done" value={`${s.done} / ${s.total}`} hint="tasks completed" tone="ok" />
      <StatTile label="Open" value={s.open} {...t('open')} />
      <StatTile label="Overdue" value={s.overdue} tone={s.overdue ? 'danger' : 'neutral'} {...t('overdue')} />
      <StatTile label="Blocked" value={s.blocked} tone={s.blocked ? 'warn' : 'neutral'} {...t('blocked')} />
      <StatTile label="Due in 2 days" value={s.due_soon} {...t('due_soon')} />
      <StatTile label="Unassigned" value={s.unassigned} tone={s.unassigned ? 'warn' : 'neutral'} {...t('unassigned')} />
    </div>
  );
}

/** "Showing: Overdue (3) · Show everything" bar above the filtered list. */
export function TileBar({ tile, count, onClear }: { tile: TileKey; count: number; onClear: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
      <span>Showing <strong>{TILE_LABEL[tile]}</strong> ({count})</span>
      <button type="button" onClick={onClear} className="ml-auto rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100">Show everything</button>
    </div>
  );
}
