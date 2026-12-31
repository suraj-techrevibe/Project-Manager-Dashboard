import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import ReviewPanel from './ReviewPanel';
import { QA_TASK_EVENT } from '../../../lib/pmQa';
import { button, errorMessage, type Payload, type QAItem } from './types';

const signature = (i: QAItem) => JSON.stringify([i.stage, i.updated_at, i.title, i.remarks]);

/** The QA review of one Taskmandu task, opened over whatever screen asked for it (see openQaTask). */
export default function QaTaskModal() {
  const [taskId, setTaskId] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [item, setItem] = useState<QAItem | null>(null);
  const [error, setError] = useState('');
  const opened = useRef('');
  const latest = useRef<QAItem | null>(null);
  latest.current = item;

  useEffect(() => {
    const open = (e: Event) => { setData(null); setItem(null); setError(''); setTaskId((e as CustomEvent<string>).detail); };
    window.addEventListener(QA_TASK_EVENT, open);
    return () => window.removeEventListener(QA_TASK_EVENT, open);
  }, []);

  useEffect(() => {
    if (!taskId) return;
    let current = true;
    axios.get<Payload>('/pm/api/qa-center').then(res => {
      if (!current) return;
      const hit = res.data.items.find(i => i.kind === 'task' && i.task_id === taskId);
      if (!hit) return setError('This task is not in the QA Center yet. It appears once Taskmandu has it in review; sync and try again.');
      opened.current = signature(hit);
      setData(res.data); setItem(hit);
    }).catch(e => { if (current) setError(errorMessage(e, 'Could not load the QA details.')); });
    return () => { current = false; };
  }, [taskId]);

  const close = () => {
    setTaskId(null);
    // A verdict or an edit changes the task's status: have Goals & plans, Plan manager and the task screens reload.
    if (!latest.current || signature(latest.current) !== opened.current) ['pm:synced', 'pm:operations-imported', 'pm:plan-workspace-changed'].forEach(n => window.dispatchEvent(new Event(n)));
  };

  useEffect(() => {
    if (!taskId) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Escape inside a field must not throw away what is being typed.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('input, textarea, select')) close(); };
    window.addEventListener('keydown', key);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', key); };
  }, [taskId]);

  if (!taskId) return null;
  return <div role="dialog" aria-modal="true" aria-label="QA details" className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 p-2 sm:p-6">
    <div className="mx-auto max-w-3xl rounded-2xl bg-slate-100 p-2 shadow-xl sm:p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">QA details</h2>
        <button type="button" className={button} onClick={close}>Close</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{error}</p>}
      {!error && !item && <p className="p-3 text-sm text-slate-500">Loading…</p>}
      {data && item && <ReviewPanel key={item.key} members={data.members} staff={data.staff} projects={data.projects} businesses={data.businesses} sites={data.sites} item={item}
        onChange={setItem} onClose={close} onDeleted={() => { setItem(null); close(); }} />}
    </div>
  </div>;
}
