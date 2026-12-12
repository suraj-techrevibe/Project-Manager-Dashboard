import { useEffect, useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import TaskDetail from '../Projects/TaskDetail';
import { resolveEmployeeName, useEmployees } from '../Projects/ui';
import type { Employee, Project, ProjectTask } from '@/types/pm';

/** The standard editable task detail in a popup. Saving goes through the same code as Projects & tasks, so Taskmandu is updated. */
export default function TaskModal({ projectId, taskId, onClose }: { projectId: string; taskId: string; onClose: (changed: boolean) => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const { employees } = useEmployees();

  useEffect(() => {
    let live = true;
    pmApi.project(projectId).then(({ data }) => live && setProject(data.project)).catch((e) => live && setErr(e?.response?.data?.message ?? e?.message ?? 'Could not load the task.'));
    return () => { live = false; };
  }, [projectId]);

  const task: ProjectTask | null = project?.tasks.find((t) => t._id === taskId) ?? null;
  const close = () => onClose(changed);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label="Task details" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-slate-50 shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0"><p className="text-xs text-slate-500">{project?.name ?? 'Loading…'}</p><h2 className="truncate text-sm font-semibold text-slate-900">{task?.title ?? ''}</h2></div>
          <button type="button" onClick={close} aria-label="Close task details" className="rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          {err && <p className="text-sm text-red-700">{err}</p>}
          {!err && !project && <p className="text-sm text-slate-500">Loading…</p>}
          {project && !task && <p className="text-sm text-slate-600">This task is no longer in Taskmandu (it may have been moved or deleted). Refresh the page after the next sync.</p>}
          {project && task && (
            <TaskDetail key={`${project._id}:${task._id}`} project={project} task={task} employees={employees as Employee[]} nameFor={(id) => resolveEmployeeName(employees, id)}
              onChanged={(p) => { setProject(p); setChanged(true); }} onBack={close} showBackButton={false} />
          )}
        </div>
      </div>
    </div>
  );
}
