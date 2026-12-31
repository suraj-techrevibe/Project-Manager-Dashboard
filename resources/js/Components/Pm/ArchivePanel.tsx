import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import { pmApi } from '../../lib/pmApi';

type Type = 'tasks' | 'plans' | 'goals' | 'actions';
type Item = { id: number; task_id: string | null; title: string; meta: string | null; archived_at: string | null };
const TABS: [Type, string][] = [['tasks', 'Tasks'], ['plans', 'Plans'], ['goals', 'Goals'], ['actions', 'Action items']];
const button = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export default function ArchivePanel() {
  const [type, setType] = useState<Type>('tasks');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Partial<Record<Type, number>>>({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      axios.get('/pm/api/archive/list', { params: { type, q, page } }).then(({ data }) => {
        if (!live) return;
        setItems((old) => (page === 1 ? data.items : [...old, ...data.items]));
        setCounts(data.counts); setMore(data.more);
      }).catch(() => live && setMessage('Unable to load the archive.'));
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [type, q, page, version]);

  const reload = useCallback(() => { setPage(1); setVersion((v) => v + 1); window.dispatchEvent(new Event('pm:synced')); }, []);
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true); setMessage('');
    try { await action(); setMessage(done); reload(); }
    catch (e: any) { setMessage(e?.response?.data?.message || 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  };
  const restore = (i: Item) => run(() => {
    if (type === 'tasks') return axios.post('/pm/api/archive/restore', { task_id: i.task_id });
    if (type === 'actions') return axios.post(`/pm/api/archive/actions/${i.id}/restore`);
    return pmApi.restoreOperation(type, i.id);
  }, `Restored "${i.title}".`);

  return <div className="space-y-4">
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
      <p className="font-semibold text-slate-900">Archiving is automatic, every night</p>
      <ul className="mt-1 list-disc pl-5">
        <li>Tasks: completed, passed QA and 14 days old.</li>
        <li>Plans: completed, rejected, or every task finished, then unchanged for 14 days.</li>
        <li>Goals: completed, or all its plans archived, for 14 days.</li>
        <li>Action items: done for 14 days.</li>
      </ul>
      <button type="button" className={`${button} mt-3`} disabled={busy} onClick={() => run(() => axios.post('/pm/api/archive/run'), 'Rules applied.')}>Apply rules now</button>
    </section>
    <div className="flex flex-wrap items-center gap-2">
      {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={type === key} className={`${button} ${type === key ? 'bg-indigo-50 text-indigo-700' : ''}`}
        onClick={() => { setType(key); setPage(1); setItems([]); }}>{label} ({counts[key] ?? 0})</button>)}
      <input type="search" aria-label="Search the archive" placeholder="Search titles" className="ml-auto rounded-md border-slate-300 text-sm" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {type === 'tasks' && (counts.tasks ?? 0) > 0 && <button type="button" className={button} disabled={busy}
        onClick={() => window.confirm('Restore every archived task?') && run(() => axios.post('/pm/api/archive/restore-all'), 'All tasks restored.')}>Restore all tasks</button>}
    </div>
    {message && <p role="status" className="text-sm text-indigo-700">{message}</p>}
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
      {!items.length && <li className="p-6 text-center text-sm text-slate-500">Nothing archived here.</li>}
      {items.map((i) => <li key={i.id} className="flex items-center gap-3 px-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800">{i.title}</p>
          <p className="text-xs text-slate-500">{[i.meta, i.archived_at && `archived ${new Date(i.archived_at).toLocaleDateString('en-AU')}`].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className={button} disabled={busy} onClick={() => restore(i)}>Restore</button>
      </li>)}
    </ul>
    {more && <button type="button" className={button} onClick={() => setPage((p) => p + 1)}>Load 50 more</button>}
  </div>;
}
