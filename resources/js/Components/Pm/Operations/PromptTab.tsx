import { useEffect, useState } from 'react';
import { GOAL_PROMPT } from '../../../lib/goalPrompt';
import { pmApi, type SavedPrompt } from '../../../lib/pmApi';

const BUILT_IN = 'Goals & plans';
const btn = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const field = 'w-full rounded-lg border border-slate-300 text-slate-900';

type Draft = { id: number | null; key: 'goals' | null; title: string; body: string };
const errText = (e: any) => e?.response?.data?.message || e?.message || 'failed';

export default function PromptTab() {
  const [saved, setSaved] = useState<SavedPrompt[] | null>(null);
  const [picked, setPicked] = useState<number | 'goals'>('goals');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { pmApi.prompts().then(r => setSaved(r.data.prompts)).catch(e => setError(`Could not load your saved prompts: ${errText(e)}`)); }, []);

  const goals = saved?.find(p => p.key === 'goals');
  const others = (saved ?? []).filter(p => !p.key);
  const mine = picked === 'goals' ? undefined : others.find(p => p.id === picked);
  const current: Draft = mine ?? goals ?? { id: null, key: 'goals', title: BUILT_IN, body: GOAL_PROMPT };

  const flash = (m: string) => { setNote(m); window.setTimeout(() => setNote(''), 2500); };
  const copy = () => navigator.clipboard.writeText(current.body).then(() => flash('Copied.')).catch(() => window.alert('Select the text and copy it.'));

  async function run(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(errText(e)); }
    setBusy(false);
  }
  const save = () => run(async () => {
    const d = draft!; const data = { title: d.title.trim(), body: d.body };
    const { prompt } = (d.id ? await pmApi.updatePrompt(d.id, data) : await pmApi.createPrompt(d.key ? { ...data, key: d.key } : data)).data;
    setSaved(list => [...(list ?? []).filter(p => p.id !== prompt.id), prompt].sort((a, b) => a.id - b.id));
    setPicked(prompt.key ? 'goals' : prompt.id); setDraft(null); flash('Saved.');
  });
  const remove = (question: string) => {
    if (!current.id || !window.confirm(question)) return;
    const id = current.id;
    void run(async () => { await pmApi.deletePrompt(id); setSaved(list => (list ?? []).filter(p => p.id !== id)); setPicked('goals'); });
  };
  const cancel = () => {
    const before = draft!.id || draft!.key ? current : { title: '', body: '' };
    if ((draft!.title !== before.title || draft!.body !== before.body) && !window.confirm('Discard your changes?')) return;
    setDraft(null); setError('');
  };

  return <div className="space-y-3">
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {draft ? <>
      <label className="block text-sm font-medium text-slate-700">Name<input aria-label="Name" className={`${field} mt-1 text-sm`} value={draft.title} maxLength={120} disabled={draft.key === 'goals'} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label className="block text-sm font-medium text-slate-700">Prompt<textarea aria-label="Prompt text" className={`${field} mt-1 h-[60vh] font-mono text-xs`} value={draft.body} maxLength={60000} spellCheck onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy || !draft.title.trim() || !draft.body.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className={btn} disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </> : <>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Prompt" className="min-w-0 max-w-full flex-1 rounded-lg border border-slate-300 text-sm text-slate-900 sm:flex-none sm:min-w-64" value={picked} onChange={e => setPicked(e.target.value === 'goals' ? 'goals' : Number(e.target.value))}>
          <option value="goals">{BUILT_IN}</option>
          {others.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <button type="button" className={btn} disabled={!saved} onClick={() => setDraft({ id: null, key: null, title: '', body: '' })}>Add prompt</button>
      </div>
      {picked === 'goals' && <p className="text-sm text-slate-600">Copy this into Claude, fill in the first five lines, then paste the reply into Goals &amp; plans → Import from template.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primary} disabled={!saved && !error} onClick={() => void copy()}>Copy prompt</button>
        <button type="button" className={btn} disabled={!saved || busy} onClick={() => setDraft({ ...current })}>Edit</button>
        {mine && <button type="button" className={btn} disabled={busy} onClick={() => remove(`Delete “${mine.title}”?`)}>Delete</button>}
        {picked === 'goals' && goals && <button type="button" className={btn} disabled={busy} onClick={() => remove('Replace your edited version with the original prompt?')}>Reset to original</button>}
        {note && <span role="status" className="text-sm text-emerald-700">{note}</span>}
      </div>
      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800">{current.body}</pre>
    </>}
  </div>;
}
