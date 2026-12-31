import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ReactNode } from 'react';
import type { PmRoadmapItem } from '../../../types/pm';

export type MilestoneSort = 'sequence' | 'due' | 'priority' | 'status';
export type MilestoneFilters = { q: string; status: string; owner: string; due: string; sort: MilestoneSort };
export const NO_FILTERS: MilestoneFilters = { q: '', status: 'all', owner: 'all', due: 'all', sort: 'sequence' };

export const isClosed = (m: PmRoadmapItem) => m.status === 'completed' || m.status === 'cancelled';
export const dueOf = (m: PmRoadmapItem) => m.task_details?.due_date || m.target_date || '';
export const isFiltering = (f: MilestoneFilters) => !!f.q.trim() || f.status !== 'all' || f.owner !== 'all' || f.due !== 'all';

const PRIORITY = ['Critical', 'High', 'Medium', 'Low'];
const STATUS = ['blocked', 'in_progress', 'planned', 'completed', 'cancelled'];

export function applyFilters(list: PmRoadmapItem[], f: MilestoneFilters, today: string): PmRoadmapItem[] {
  const q = f.q.trim().toLowerCase();
  const week = new Date(`${today}T00:00:00Z`);
  week.setUTCDate(week.getUTCDate() + 7);
  const soon = week.toISOString().slice(0, 10);
  const found = list.filter((m) => {
    const due = dueOf(m);
    if (q && !`${m.title} ${m.description ?? ''} ${m.success_measure ?? ''}`.toLowerCase().includes(q)) return false;
    if (f.status === 'open' ? isClosed(m) : f.status !== 'all' && m.status !== f.status) return false;
    if (f.owner !== 'all' && (m.task_details?.owner_name || '') !== (f.owner === 'none' ? '' : f.owner)) return false;
    if (f.due === 'overdue') return !!due && due < today && !isClosed(m);
    if (f.due === 'week') return !!due && due >= today && due <= soon;
    if (f.due === 'none') return !due;
    return true;
  });
  if (f.sort === 'sequence') return found;
  const rank = (order: string[], v?: string | null) => { const i = order.indexOf(v ?? ''); return i < 0 ? order.length : i; };
  return [...found].sort((a, b) =>
    f.sort === 'due' ? (dueOf(a) || '9999').localeCompare(dueOf(b) || '9999')
      : f.sort === 'priority' ? rank(PRIORITY, a.task_details?.priority) - rank(PRIORITY, b.task_details?.priority)
        : rank(STATUS, a.status) - rank(STATUS, b.status));
}

function SortableRow({ id, draggable, first, last, onMove, children }: { id: number; draggable: boolean; first: boolean; last: boolean; onMove: (by: number) => void; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !draggable });
  const arrow = 'px-1 text-xs text-slate-400 hover:text-slate-800 disabled:opacity-20';
  return <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`flex items-start gap-1 rounded-md [&>button]:mt-2 [&>span]:mt-2 sm:gap-2 ${isDragging ? 'relative z-10 bg-indigo-50 shadow' : ''}`}>
    {draggable && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label="Drag to reorder" className="shrink-0 cursor-grab touch-none select-none px-1 text-slate-400 active:cursor-grabbing">⠿</button>}
    <div className="min-w-0 flex-1">{children}</div>
    {draggable && <span className="hidden shrink-0 sm:flex">
      <button type="button" aria-label="Move up" className={arrow} disabled={first} onClick={() => onMove(-1)}>↑</button>
      <button type="button" aria-label="Move down" className={arrow} disabled={last} onClick={() => onMove(1)}>↓</button>
    </span>}
  </div>;
}

/** Milestones of one plan. Drag or use the arrows to change the order they are executed in. */
export default function MilestoneList({ items, draggable, onReorder, render }: {
  items: PmRoadmapItem[]; draggable: boolean; onReorder: (ids: number[]) => void; render: (m: PmRoadmapItem) => ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = items.map((m) => m.id);
  const move = (from: number, to: number) => { if (to >= 0 && to < ids.length && from !== to) onReorder(arrayMove(ids, from, to)); };
  const end = ({ active, over }: DragEndEvent) => { if (over) move(ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id))); };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {items.map((m, i) => <SortableRow key={m.id} id={m.id} draggable={draggable && items.length > 1} first={i === 0} last={i === items.length - 1} onMove={(by) => move(i, i + by)}>{render(m)}</SortableRow>)}
    </SortableContext>
  </DndContext>;
}
