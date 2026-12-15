import { useEffect, useState } from 'react';
import axios from 'axios';
import { TaskComposerModal } from '../TaskComposer';
import { SOURCE_LABEL, ReasonTags, StatusBadge, dueText } from './shared';
import type { CheckinItem } from '@/types/pmCheckin';

const api = axios.create({ baseURL: '/pm/api' });
const msg = (e: unknown, fallback: string) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;
const btn = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';

/**
 * Check-in items that are not Taskmandu tasks (action items, QA, meeting, request, investigation) open here,
 * on top of the Check-in, so you can act on them without leaving the page.
 */
export default function ItemPanel({ item, onClose }: { item: CheckinItem; onClose: (changed: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [note, setNote] = useState('');
  const [compose, setCompose] = useState(false);
  const close = () => onClose(changed);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !compose && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setError(null); setDone(null);
    try { await fn(); setDone(label); setChanged(true); } catch (e) { setError(msg(e, 'That did not work. Try again.')); } finally { setBusy(false); }
  };

  const isAction = item.source === 'action';
  const isQa = item.source === 'qa_review' || item.source === 'qa_issue';
  const qaKind = item.source === 'qa_review' ? 'task' : 'issue';
  const taskTitle = item.title.replace(/^(QA|Request|Investigation): /, '');

  return (
    <>
      <div className="fixed inset-0 z-[70] flex justify-end bg-slate-950/40" role="dialog" aria-modal="true" aria-label="Check-in item" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        <aside className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="min-w-0">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">{SOURCE_LABEL[item.source]}</span>
              <h2 className="mt-1 break-words text-base font-semibold text-slate-900">{item.title}</h2>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">✕</button>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm text-slate-700">
            <div className="flex flex-wrap items-center gap-1.5"><StatusBadge item={item} /><ReasonTags item={item} /></div>
            <dl className="grid grid-cols-[6rem_1fr] gap-y-1.5">
              {item.people.length > 0 && <><dt className="text-slate-500">Person</dt><dd>{item.people.join(', ')}</dd></>}
              {item.project && <><dt className="text-slate-500">Project</dt><dd>{item.project}</dd></>}
              {item.due && <><dt className="text-slate-500">Due</dt><dd>{dueText(item.due)}</dd></>}
              {item.since && <><dt className="text-slate-500">Since</dt><dd>{item.since}</dd></>}
              {item.detail && <><dt className="text-slate-500">Detail</dt><dd className="whitespace-pre-wrap break-words">{item.detail}</dd></>}
            </dl>

            {isQa && (
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="ci-qa-note">Failure note (required to fail)</label>
                <textarea id="ci-qa-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="What is wrong, and what should the developer fix?" />
              </div>
            )}

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">{error}</p>}
            {done && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">{done}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
            {isAction && <>
              <button type="button" className={btn} disabled={busy} onClick={() => void run('Followed up.', () => api.post(`/action-items/${item.source_id}/follow-ups`, { body: null, follow_up_date: null }))}>Followed up</button>
              <button type="button" className={btn} disabled={busy} onClick={() => void run('Marked done.', () => api.patch(`/action-items/${item.source_id}`, { status: 'Done' }))}>Done</button>
            </>}
            {isQa && <>
              <button type="button" className={primary} disabled={busy} onClick={() => void run('Passed.', () => api.patch(`/qa-center/items/${qaKind}/${item.source_id}`, { stage: 'Passed' }))}>Pass</button>
              <button type="button" className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50" disabled={busy || !note.trim()} onClick={() => void run('Failed and sent back.', () => api.patch(`/qa-center/items/${qaKind}/${item.source_id}`, { stage: 'Failed', fail_note: note.trim() }))}>Fail</button>
            </>}
            {!isQa && <button type="button" className={btn} disabled={busy} onClick={() => setCompose(true)}>Create task</button>}
            {item.url && <a href={item.url} target="_blank" rel="noreferrer" className="ml-auto text-sm text-indigo-700 underline">Open full page ↗</a>}
          </div>
        </aside>
      </div>
      {compose && (
        <TaskComposerModal heading="Create task from this item" initial={[{ title: taskTitle, description: [item.detail, item.project && `Project: ${item.project}`].filter(Boolean).join('\n') }]}
          onClose={() => setCompose(false)} onCreated={() => { setCompose(false); setChanged(true); setDone('Task created in Taskmandu.'); }} />
      )}
    </>
  );
}
