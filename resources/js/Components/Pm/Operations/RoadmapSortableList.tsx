import { DndContext, KeyboardSensor, MeasuringStrategy, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ReactNode } from 'react';

function SortableRow({ id, disabled, rowClassName, children }: {
  id: number; disabled: boolean;
  rowClassName?: string; children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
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
  </div>;
}

/** Reusable drag ordering for roadmap goals and plans. Hidden rows keep their relative positions on the server. */
/** Rows are tall, so closestCenter picks the wrong neighbour. Use the pointer position first and fall back to the nearest centre. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

export default function RoadmapSortableList<T,>({ items, getId, disabled = false, rowClassName, onReorder, onDragState, render }: {
  items: T[];
  getId: (item: T) => number;
  disabled?: boolean;
  rowClassName?: string;
  onReorder: (ids: number[]) => void;
  /** Tells the parent a drag started or ended, so it can collapse tall rows while dragging. */
  onDragState?: (active: boolean) => void;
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
    onDragState?.(false);
    if (!over) return;
    move(ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
  };

  return <DndContext
    sensors={sensors}
    collisionDetection={collision}
    // Rows collapse when a drag starts, so their positions must be measured again while dragging.
    measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
    onDragStart={() => onDragState?.(true)}
    onDragCancel={() => onDragState?.(false)}
    onDragEnd={end}
  >
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {items.map((item, index) => <SortableRow
        key={getId(item)}
        id={getId(item)}
        disabled={disabled || items.length < 2}
        rowClassName={rowClassName}
      >{render(item, index)}</SortableRow>)}
    </SortableContext>
  </DndContext>;
}
