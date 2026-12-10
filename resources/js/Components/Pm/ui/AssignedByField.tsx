import { useEffect, useState } from 'react';
import PersonSelect from './PersonSelect';
import { getAssignedBy, setAssignedBy } from '../../../lib/assignedBy';

/** "Assigned by" for tasks pushed to Taskmandu: pick a Taskmandu staff member or type a name. Remembered in this browser. */
export default function AssignedByField({ className = '' }: { className?: string }) {
  const [v, setV] = useState(getAssignedBy);
  useEffect(() => { const f = () => setV(getAssignedBy()); window.addEventListener('pm-assigned-by', f); return () => window.removeEventListener('pm-assigned-by', f); }, []);
  return <label className={`flex flex-wrap items-center gap-2 text-xs text-slate-500 ${className}`}><span>Assigned by</span>
    <PersonSelect value={v} onChange={setAssignedBy} placeholder="Me (signed-in user)" ariaLabel="Assigned by" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800" /></label>;
}
