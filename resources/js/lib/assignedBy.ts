const KEY = 'pm.assignedBy';
/** The name tasks are "assigned by" when pushed to Taskmandu. Empty = the signed-in user. Kept per browser. */
export function getAssignedBy(): string {
  try { return window.localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}
export function setAssignedBy(name: string) {
  try { if (name.trim()) window.localStorage.setItem(KEY, name.trim()); else window.localStorage.removeItem(KEY); } catch { /* memory only */ }
  window.dispatchEvent(new Event('pm-assigned-by'));
}
