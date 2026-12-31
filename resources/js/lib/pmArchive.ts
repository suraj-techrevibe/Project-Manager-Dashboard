import axios from 'axios';

/** Reload the task screens after the archive changes (they already listen for this). */
const refresh = () => window.dispatchEvent(new Event('pm:synced'));

export const archiveCompleted = async () => {
  if (!window.confirm('Archive only tasks that are Completed and have Passed QA? Other completed tasks will stay visible. Archived tasks remain in totals and can be restored.')) return;
  await axios.post('/pm/api/archive/completed').then(refresh).catch(() => window.alert('Unable to archive. Try again.'));
};
export const restoreAll = async () => {
  if (!window.confirm('Restore every archived task?')) return;
  await axios.post('/pm/api/archive/restore-all').then(refresh).catch(() => window.alert('Unable to restore. Try again.'));
};
export const restoreTask = (taskId: string) =>
  axios.post('/pm/api/archive/restore', { task_id: taskId }).then(refresh).catch(() => window.alert('Unable to restore. Try again.'));
export const searchArchived = (q: string, page = 1) =>
  axios.get<{ task_ids: string[]; total: number; more: boolean }>('/pm/api/archive/search', { params: { q, page } }).then((r) => r.data);
