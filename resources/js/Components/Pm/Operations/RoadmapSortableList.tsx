import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ReactNode } from 'react';

function SortableRow({ id, disabled, first, last, onMove, rowClassName, children }: {
  id: number; disabled: boolean; first: boolean; last: boolean; onMove: (by: number) => void;
  rowClassName?: string; children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const arrow = 'px-1 text-xs text-slate-400 hover:text-slate-800 disabled:opacity-20';
  return <div
    ref={setNodeRef}
    style={{ transform: CSS.Translate.toString(transform), transition }}
    role="listitem"
    className={`flex items-start gap-2 rounded-md ${rowClassName ?? ''} ${isDragging ? 'relative z-10 bg-indigo-50 shadow' : ''}`}
  >
    {!disabled && <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label="Drag to reorder"
      title="Drag to reorder"
      className="mt-1 shrink-0 cursor-grab touch-none select-none px-1 text-slate-400 active:cursor-grabbing"
    >⠿</button>}
    <div className="min-w-0 flex-1">{children}</div>
    {!disabled && <span className="mt-1 flex shrink-0">
      <button type="button" aria-label="Move up" className={arrow} disabled={first} onClick={() => onMove(-1)}>↑</button>
      <button type="button" aria-label="Move down" className={arrow} disabled={last} onClick={() => onMove(1)}>↓</button>
    </span>}
  </div>;
}

/** Reusable drag ordering for roadmap goals and plans. Hidden rows keep their relative positions on the server. */
export default function RoadmapSortableList<T,>({ items, getId, disabled = false, rowClassName, onReorder, render }: {
  items: T[];
  getId: (item: T) => number;
  disabled?: boolean;
  rowClassName?: string;
  onReorder: (ids: number[]) => void;
  render: (item: T, index: number) => ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const ids = items.map(getId);
  const move = (from: number, to: number) => {
    if (to >= 0 && to < ids.length && from !== to) onReorder(arrayMove(ids, from, to));
  };
  const end = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    move(ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
  };

  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {items.map((item, index) => <SortableRow
        key={getId(item)}
        id={getId(item)}
        disabled={disabled || items.length < 2}
        first={index === 0}
        last={index === items.length - 1}
        rowClassName={rowClassName}
        onMove={(by) => move(index, index + by)}
      >{render(item, index)}</SortableRow>)}
    </SortableContext>
  </DndContext>;
}
