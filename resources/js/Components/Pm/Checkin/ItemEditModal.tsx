import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import axios from 'axios';
import { TaskComposerModal } from '../TaskComposer';
import { SOURCE_LABEL } from './shared';
import type { CheckinItem } from '@/types/pmCheckin';

const api = axios.create({ baseURL: '/pm/api' });
const field = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900';
const label = 'block text-xs font-semibold uppercase tracking-wide text-slate-500';
const day = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const errMsg = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'That did not save. Try again.';

type Rec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function Shell({ item, onClose, onSubmit, busy, error, saveLabel = 'Save', children }: {
  item: CheckinItem; onClose: () => void; onSubmit: (e: FormEvent) => void; busy: boolean; error: string | null; saveLabel?: string; children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-label={`Edit ${SOURCE_LABEL[item.source]}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={onSubmit} className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">{SOURCE_LABEL[item.source]}</span>
            <h2 className="mt-1 break-words text-base font-semibold text-slate-900">Edit</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">{children}{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}</div>
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? 'Saving…' : saveLabel}</button>
        </div>
      </form>
    </div>
  );
}

const F = ({ name, children }: { name: string; children: ReactNode }) => <label className="block"><span className={label}>{name}</span><div className="mt-1">{children}</div></label>;

/** Loads the record, shows its form, and PATCHes only what the form edits. */
function useRecord(load: () => Promise<Rec | undefined>) {
  const [rec, setRec] = useState<Rec | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { load().then((r) => (r ? setRec(r) : setError('This item no longer exists. Refresh the Check-in.'))).catch(() => setError('Could not load this item.')); /* eslint-disable-next-line */ }, []);
  return { rec, error };
}

function Loading({ item, onClose, error }: { item: CheckinItem; onClose: () => void; error: string | null }) {
  return <Shell item={item} onClose={onClose} onSubmit={(e) => e.preventDefault()} busy error={error} saveLabel="Save"><p className="text-sm text-slate-500">{error ? '' : 'Loading…'}</p></Shell>;
}

function useSave(patch: (body: Rec) => Promise<unknown>, onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (body: Rec) => { setBusy(true); setError(null); try { await patch(body); onSaved(); } catch (e) { setError(errMsg(e)); setBusy(false); } };
  return { busy, error, save };
}

function ActionForm({ item, onClose, onSaved }: Props) {
  const { rec, error: loadErr } = useRecord(async () => (await api.get<{ items: Rec[] }>('/action-items')).data.items.find((i) => String(i.id) === String(item.source_id)));
  if (!rec) return <Loading item={item} onClose={onClose} error={loadErr} />;
  return <ActionInner item={item} rec={rec} onClose={onClose} onSaved={onSaved} />;
}
function ActionInner({ item, rec, onClose, onSaved }: Props & { rec: Rec }) {
  const [f, setF] = useState({ title: rec.title ?? '', notes: rec.notes ?? '', priority: rec.priority ?? 'Medium', status: rec.status ?? 'Open', due_date: day(rec.due_date), follow_up_date: day(rec.follow_up_date), waiting_for: rec.waiting_for ?? '' });
  const { busy, error, save } = useSave((b) => api.patch(`/action-items/${item.source_id}`, b), onSaved);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Shell item={item} onClose={onClose} busy={busy} error={error} onSubmit={(e) => { e.preventDefault(); void save({ ...f, due_date: f.due_date || null, follow_up_date: f.follow_up_date || null, waiting_for: f.waiting_for || null, notes: f.notes || null }); }}>
      <F name="Title"><input className={field} value={f.title} onChange={set('title')} required maxLength={200} /></F>
      <F name="Details"><textarea className={field} rows={4} value={f.notes} onChange={set('notes')} /></F>
      <div className="grid gap-3 sm:grid-cols-2">
        <F name="Status"><select className={field} value={f.status} onChange={set('status')}>{['Open', 'Waiting', 'Done', 'Archived'].map((s) => <option key={s}>{s}</option>)}</select></F>
        <F name="Priority"><select className={field} value={f.priority} onChange={set('priority')}>{['High', 'Medium', 'Low'].map((s) => <option key={s}>{s}</option>)}</select></F>
        <F name="Due"><input type="date" className={field} value={f.due_date} onChange={set('due_date')} /></F>
        <F name="Follow up"><input type="date" className={field} value={f.follow_up_date} onChange={set('follow_up_date')} /></F>
      </div>
      <F name="Waiting for (person)"><input className={field} value={f.waiting_for} onChange={set('waiting_for')} maxLength={120} /></F>
    </Shell>
  );
}

const REQUEST_STATUSES = ['received', 'needs_clarification', 'in_review', 'approved', 'rejected', 'deferred', 'planned'];
function RequestForm({ item, onClose, onSaved }: Props) {
  const { rec, error: loadErr } = useRecord(async () => (await api.get<{ intakes: Rec[] }>('/intakes', { params: { kind: 'request' } })).data.intakes.find((i) => String(i.id) === String(item.source_id)));
  if (!rec) return <Loading item={item} onClose={onClose} error={loadErr} />;
  return <RequestInner item={item} rec={rec} onClose={onClose} onSaved={onSaved} />;
}
function RequestInner({ item, rec, onClose, onSaved }: Props & { rec: Rec }) {
  const [f, setF] = useState({ title: rec.title ?? '', description: rec.description ?? '', priority: rec.priority ?? 'medium', status: rec.status ?? 'received', requested_due_at: day(rec.requested_due_at), clarification: rec.clarification ?? '', decision_notes: rec.decision_notes ?? '' });
  const { busy, error, save } = useSave((b) => api.patch(`/intakes/${item.source_id}`, b), onSaved);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Shell item={item} onClose={onClose} busy={busy} error={error} onSubmit={(e) => { e.preventDefault(); void save({ ...f, description: f.description || null, requested_due_at: f.requested_due_at || null, clarification: f.clarification || null, decision_notes: f.decision_notes || null }); }}>
      <F name="Title"><input className={field} value={f.title} onChange={set('title')} required maxLength={200} /></F>
      <F name="Description"><textarea className={field} rows={4} value={f.description} onChange={set('description')} /></F>
      <div className="grid gap-3 sm:grid-cols-3">
        <F name="Status"><select className={field} value={f.status} onChange={set('status')}>{REQUEST_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select></F>
        <F name="Priority"><select className={field} value={f.priority} onChange={set('priority')}>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s}>{s}</option>)}</select></F>
        <F name="Needed by"><input type="date" className={field} value={f.requested_due_at} onChange={set('requested_due_at')} /></F>
      </div>
      <F name="Clarification"><textarea className={field} rows={2} value={f.clarification} onChange={set('clarification')} /></F>
      <F name="Decision notes"><textarea className={field} rows={2} value={f.decision_notes} onChange={set('decision_notes')} /></F>
    </Shell>
  );
}

function InvestigationForm({ item, onClose, onSaved }: Props) {
  const { rec, error: loadErr } = useRecord(async () => (await api.get<{ investigation: Rec }>(`/investigations/${item.source_id}`)).data.investigation);
  if (!rec) return <Loading item={item} onClose={onClose} error={loadErr} />;
  return <InvestigationInner item={item} rec={rec} onClose={onClose} onSaved={onSaved} />;
}
function InvestigationInner({ item, rec, onClose, onSaved }: Props & { rec: Rec }) {
  const [f, setF] = useState({ areas_reviewed: rec.areas_reviewed ?? '', findings: rec.findings ?? '', issues: rec.issues ?? '', recommendations: rec.recommendations ?? '', notes: rec.notes ?? '' });
  const { busy, error, save } = useSave((b) => api.patch(`/investigations/${item.source_id}/findings`, b), onSaved);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Shell item={item} onClose={onClose} busy={busy} error={error} onSubmit={(e) => { e.preventDefault(); void save(f); }}>
      <p className="text-sm text-slate-600">{item.title}{item.detail ? ` · ${item.detail}` : ''}</p>
      {([['areas_reviewed', 'Areas reviewed'], ['findings', 'Findings'], ['issues', 'Issues'], ['recommendations', 'Recommendations'], ['notes', 'Notes']] as const).map(([k, n]) => (
        <F key={k} name={n}><textarea className={field} rows={3} value={f[k]} onChange={set(k)} /></F>
      ))}
    </Shell>
  );
}

function QaForm({ item, onClose, onSaved }: Props) {
  const kind = item.source === 'qa_review' ? 'task' : 'issue';
  const { rec, error: loadErr } = useRecord(async () => (await api.get<{ items: Rec[] }>('/qa-center')).data.items.find((i) => i.kind === kind && String(i.id) === String(item.source_id)));
  if (!rec) return <Loading item={item} onClose={onClose} error={loadErr} />;
  return <QaInner item={item} kind={kind} rec={rec} onClose={onClose} onSaved={onSaved} />;
}
function QaInner({ item, kind, rec, onClose, onSaved }: Props & { kind: string; rec: Rec }) {
  const [f, setF] = useState({ stage: rec.stage ?? 'Queue', remarks: rec.remarks ?? '', fail_note: rec.fail_note ?? '' });
  const { busy, error, save } = useSave((b) => api.patch(`/qa-center/items/${kind}/${item.source_id}`, b), onSaved);
  const decided = f.stage !== rec.stage;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Shell item={item} onClose={onClose} busy={busy} error={error} onSubmit={(e) => { e.preventDefault(); void save({ remarks: f.remarks || null, fail_note: f.fail_note || null, ...(decided ? { stage: f.stage } : {}) }); }}>
      <p className="text-sm font-medium text-slate-800">{rec.title ?? item.title}</p>
      <F name="Result"><select className={field} value={f.stage} onChange={set('stage')}>{['Queue', 'Testing', 'Passed', 'Failed'].map((s) => <option key={s}>{s}</option>)}</select></F>
      {f.stage === 'Failed' && <F name="Fail note (sent to the developer)"><textarea className={field} rows={3} value={f.fail_note} onChange={set('fail_note')} required placeholder="What is wrong, and what should be fixed?" /></F>}
      <F name="Remarks"><textarea className={field} rows={4} value={f.remarks} onChange={set('remarks')} /></F>
      {decided && <p className="text-xs text-slate-500">Saving a Pass or Fail also updates the task in Taskmandu.</p>}
    </Shell>
  );
}

type Props = { item: CheckinItem; onClose: () => void; onSaved: () => void };

/** Check-in: the edit form that fits the item's type, saved right here. Tasks and sub-tasks keep their own task popup. */
export default function ItemEditModal({ item, onClose, onSaved }: Props) {
  if (item.source === 'action') return <ActionForm item={item} onClose={onClose} onSaved={onSaved} />;
  if (item.source === 'request') return <RequestForm item={item} onClose={onClose} onSaved={onSaved} />;
  if (item.source === 'investigation') return <InvestigationForm item={item} onClose={onClose} onSaved={onSaved} />;
  if (item.source === 'qa_review' || item.source === 'qa_issue') return <QaForm item={item} onClose={onClose} onSaved={onSaved} />;
  // Meeting items are lines from the minutes that were never pushed: the next step is turning them into a task.
  return (
    <TaskComposerModal heading="Create a task from this meeting item" onClose={onClose}
      initial={[{ title: item.title, description: [item.detail, item.project && `Project: ${item.project}`].filter(Boolean).join('\n'), dueDate: item.due ?? '' }]}
      maxTasks={1} onCreated={onSaved} />
  );
}
