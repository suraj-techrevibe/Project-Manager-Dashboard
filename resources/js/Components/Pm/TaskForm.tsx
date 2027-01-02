import { useState, type ReactNode } from 'react';
import Menu from './Operations/Menu';
import AttachFile from './AttachFile';
import AssignedByField from './ui/AssignedByField';

export const taskInputCls = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';

export type SubtaskRow = {
  key: string | number; cells: ReactNode[];
  /** Read view of the row. The controls in `cells` show only while the row is being edited. */
  title: string; meta?: string; struck?: boolean;
  /** Which cell holds the title, so it gets the full width. */
  wide?: number;
  onDelete: () => void; deleteLabel?: string;
};

function Subtask({ row, cols, labels }: { row: SubtaskRow; cols: string; labels?: string[] }) {
  const [editing, setEditing] = useState(!row.title.trim());
  const open = editing && !row.struck;
  return (
    <div className="pm-tf-sub flex items-start gap-2 border-t border-slate-200/70 py-2 first:border-t-0">
      {open ? (
        <div className={`pm-tf-cells grid min-w-0 flex-1 grid-cols-2 gap-2 ${cols}`}>
          {row.cells.map((c, i) => <label key={i} className={`min-w-0 text-[11px] text-slate-500 [&>*]:w-full ${i === (row.wide ?? 0) ? 'order-first col-span-2 md:order-none md:col-span-1' : ''}`}>{labels?.[i]}{c}</label>)}
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          <p className={`break-words text-sm text-slate-800 ${row.struck ? 'line-through opacity-50' : ''}`}>{row.title.trim() || 'Untitled subtask'}</p>
          {row.meta && <p className="mt-0.5 text-xs text-slate-500">{row.struck ? 'Removed when you save' : row.meta}</p>}
        </div>
      )}
      <Menu label="Subtask actions" items={row.struck ? [{ label: 'Undo delete', onSelect: row.onDelete }] : [
        { label: editing ? 'Done' : 'Edit', onSelect: () => setEditing((v) => !v) },
        { label: row.deleteLabel ?? 'Delete', danger: true, onSelect: row.onDelete },
      ]} />
    </div>
  );
}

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
      <div className={`pm-tf-meta pm-tf-grid mt-2 grid gap-2 ${narrow ? 'grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 [&>*]:w-full [&>*]:min-w-0' : project ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>{([['Owner', owner], ['Project', project], ['Priority', priority], ['Due date', due]] as const).map(([label, control]) => control ? <div key={label} className="pm-tf-field min-w-0 [&>:last-child]:w-full"><span className="pm-tf-label sm:hidden">{label}</span>{control}</div> : null)}</div>
      <AssignedByField className="pm-tf-meta mt-2" />
      {belowGrid}
      {media}
      {toolbar && <div className="pm-tf-meta mt-2 flex flex-wrap items-center gap-2">{toolbar}</div>}
      {notices}
      {onAddSubtask && <div className="pm-tf-subs mt-3 rounded-lg bg-slate-50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Subtasks ({subtasks.length})</strong><span className="flex gap-3">{subtaskActions}<button type="button" className="text-sm text-indigo-600" onClick={onAddSubtask}>+ Add Subtask</button></span></div>
        {subtasks.map((s) => <Subtask key={s.key} row={s} cols={subtaskCols} labels={subtaskHeaders} />)}
      </div>}
      {footer}
    </article>
  );
}
