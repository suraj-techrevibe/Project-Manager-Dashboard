import type { ReactNode } from 'react';
import AttachFile from './AttachFile';
import AssignedByField from './ui/AssignedByField';

export const taskInputCls = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';

export type SubtaskRow = { key: string | number; cells: ReactNode[] };

/**
 * The standard task form layout. Every place that creates or edits a task renders this: title, description,
 * owner / project / priority / due date, optional toolbar, subtasks, footer actions. The callers supply the
 * controls (so each screen keeps its own data and rules), the layout and wording are identical everywhere.
 */
export default function TaskForm({
  index, title, onTitle, titleDisabled, titleHint, onRemove, description, onDescription,
  owner, project, priority, due, belowGrid, media, toolbar, notices,
  subtasks = [], subtaskCols = '', subtaskHeaders, onAddSubtask, subtaskActions, footer, narrow,
}: {
  index?: number;
  title: string; onTitle: (v: string) => void; titleDisabled?: boolean; titleHint?: string; onRemove?: () => void;
  description: string; onDescription: (v: string) => void;
  owner: ReactNode; project?: ReactNode; priority: ReactNode; due: ReactNode;
  belowGrid?: ReactNode; media?: ReactNode; toolbar?: ReactNode; notices?: ReactNode;
  subtasks?: SubtaskRow[]; subtaskCols?: string; subtaskHeaders?: string[]; onAddSubtask?: () => void; subtaskActions?: ReactNode;
  footer?: ReactNode;
  /** The form sits in a side column, so it only goes to one row on very wide screens. */
  narrow?: boolean;
}) {
  return (
    <article className="pm-taskform rounded-xl border border-slate-200 p-3">
      <div className="flex gap-2">
        {index !== undefined && <span className="pt-2 text-xs text-slate-400">#{index + 1}</span>}
        <input aria-label="Task title" className={`${taskInputCls} flex-1 font-medium`} value={title} disabled={titleDisabled} title={titleHint} onChange={(e) => onTitle(e.target.value)} placeholder="Task title / Requirement" />
        {onRemove && <button type="button" className="text-red-600" onClick={onRemove}>Remove</button>}
      </div>
      <div><textarea aria-label="Description" className={`${taskInputCls} mt-2 min-h-32 w-full`} rows={5} value={description} onChange={(e) => onDescription(e.target.value)} placeholder="Discussion / description: what needs to be done, and what done looks like. Paste or drop screenshots here." /><AttachFile/></div>
      <div className={`pm-tf-grid mt-2 grid gap-2 ${narrow ? 'grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 [&>*]:w-full [&>*]:min-w-0' : project ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>{owner}{project}{priority}{due}</div>
      <AssignedByField className="mt-2" />
      {belowGrid}
      {media}
      {toolbar && <div className="mt-2 flex flex-wrap items-center gap-2">{toolbar}</div>}
      {notices}
      {onAddSubtask && <div className="mt-3 rounded-lg bg-slate-50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Subtasks ({subtasks.length})</strong><span className="flex gap-3">{subtaskActions}<button type="button" className="text-sm text-indigo-600" onClick={onAddSubtask}>+ Add Subtask</button></span></div>
        <div className="overflow-x-auto">
          {subtaskHeaders && subtasks.length > 0 && <div className={`mb-1 hidden gap-2 text-xs text-slate-500 ${narrow ? 'xl:grid' : 'md:grid'} ${subtaskCols}`}>{subtaskHeaders.map((h, i) => <span key={i}>{h}</span>)}</div>}
          {subtasks.map((s) => <div key={s.key} className={`pm-tf-sub mb-2 grid gap-2 ${subtaskCols}`}>{s.cells.map((c, i) => <div key={i} className="min-w-0">{c}</div>)}</div>)}
        </div>
      </div>}
      {footer}
    </article>
  );
}
