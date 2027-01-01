import { useEffect, useState } from 'react';
import Modal from '@/Components/Modal';
import { pmApi } from '../../../lib/pmApi';
import { keepTasksIfEmpty } from '../../../lib/normalizeProject';
import TaskDetail from '../Projects/TaskDetail';
import type { Employee, Project } from '../../../types/pm';

/** The whole Taskmandu task behind a milestone: fields, owners, subtasks, files and comments. */
export default function MilestoneTaskModal({ projectId, taskId, employees, onRemove, onClose }: {
  projectId: string; taskId: string; employees: Employee[]; onRemove: () => void; onClose: () => void;
}) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    pmApi.project(projectId)
      .then(({ data }) => live && setProject(data.project))
      .catch((e: any) => live && setError(e?.response?.data?.message || 'Unable to load the task from Taskmandu.'));
    return () => { live = false; };
  }, [projectId]);
  const task = project?.tasks.find(t => t._id === taskId);
  const nameFor = (id: string) => employees.find(e => e.employeeId === id)?.name ?? id;
  const button = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50';

  return <Modal show maxWidth="xl" onClose={onClose}>
    <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[85dvh] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
        <h3 className="font-semibold text-slate-900">Task</h3>
        <span className="flex gap-2">
          <button type="button" className={button} onClick={onRemove}>Remove from plan</button>
          <button type="button" className={button} onClick={onClose}>Close</button>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {task && project
          ? <TaskDetail project={project} task={task} employees={employees} nameFor={nameFor} showBackButton={false} onBack={onClose}
              onChanged={p => setProject(current => (current ? keepTasksIfEmpty(current, p).project : p))}/>
          : <p className="text-sm text-slate-600">{error || (project ? 'This task is no longer in Taskmandu.' : 'Loading the task…')}</p>}
      </div>
    </div>
  </Modal>;
}
