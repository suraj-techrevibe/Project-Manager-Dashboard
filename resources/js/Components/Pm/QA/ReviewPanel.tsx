import { useEffect, useRef, useState } from 'react';
import Linkify from '../Linkify';
import axios from 'axios';
import { button, dateTime, errorMessage, heading, input, itemUrl, primary, stageClass, type Live, type Project, type QAItem, type Site, type Stage, type TComment } from './types';
import { Combo, splitNames } from './Combo';
import Menu from '../Operations/Menu';

const MOVES: Record<Stage, { to: Stage; label: string; tone: 'primary' | 'danger' | 'plain' }[]> = {
  Queue: [{ to: 'Testing', label: 'Start testing', tone: 'plain' }, { to: 'Failed', label: 'Fail and send back', tone: 'danger' }, { to: 'Passed', label: 'Pass', tone: 'primary' }],
  Testing: [{ to: 'Failed', label: 'Fail and send back', tone: 'danger' }, { to: 'Passed', label: 'Pass', tone: 'primary' }, { to: 'Queue', label: 'Back to queue', tone: 'plain' }],
  Failed: [{ to: 'Passed', label: 'Correct to Pass', tone: 'primary' }, { to: 'Queue', label: 'Re-queue for retest', tone: 'plain' }],
  Passed: [{ to: 'Queue', label: 'Re-open', tone: 'plain' }],
};

export default function ReviewPanel({ item, businesses, members, staff = [], projects = [], sites, onChange, onDeleted, onClose }: {
  item: QAItem; businesses: string[]; members: string[]; staff?: string[]; projects?: Project[]; sites: Site[]; onChange: (item: QAItem) => void; onDeleted: (key: string) => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [remarks, setRemarks] = useState(item.remarks ?? '');
  const [note, setNote] = useState(item.fail_note ?? '');
  const [newCheck, setNewCheck] = useState('');
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const [edit, setEdit] = useState({ title: item.title, business: item.business ?? '', site: item.site ?? '', url: item.url ?? '', assignee: item.assignee ?? '' });
  const [showHistory, setShowHistory] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const base = itemUrl(item);
  const isTask = item.kind === 'task';
  /** Checks mirror Taskmandu subtasks only for tasks inside a project. */
  const mirrored = isTask && item.in_project !== false;
  const tm = `/pm/api/qa-center/tasks/${item.id}/taskmandu`;
  const [live, setLive] = useState<Live | null>(null);
  const [liveError, setLiveError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  // A different item (or a server refresh of this one) resets the local drafts.
  useEffect(() => {
    setRemarks(item.remarks ?? ''); setNote(item.fail_note ?? ''); setError('');
    setEdit({ title: item.title, business: item.business ?? '', site: item.site ?? '', url: item.url ?? '', assignee: item.assignee ?? '' });
  }, [item.key, item.updated_at]);
  useEffect(() => { setEditing(false); setNewCheck(''); setShowHistory(false); setLive(null); setLiveError(''); setDrafts({}); }, [item.key]);

  // A Taskmandu task item reads its subtasks and comments live from Taskmandu whenever it is opened.
  async function loadLive() {
    if (!isTask) return;
    setLiveError('');
    try { const { data } = await axios.get<Live & { item: QAItem }>(tm); setLive({ task: data.task, subtasks: data.subtasks }); onChange(data.item); }
    catch (e) { setLiveError(errorMessage(e, 'Could not load from Taskmandu.')); }
  }
  useEffect(() => { void loadLive(); }, [item.key]);

  /** A write to Taskmandu: returns the fresh live data and item. */
  const tmRun = (fn: () => Promise<{ data: Live & { item: QAItem } }>, fallback: string) => {
    setBusy(true); setError('');
    return fn().then(({ data }) => { setLive({ task: data.task, subtasks: data.subtasks }); onChange(data.item); return true; })
      .catch(e => { setError(errorMessage(e, fallback)); return false; })
      .finally(() => setBusy(false));
  };
  const addComment = async (subtaskId: string | null) => {
    const key = subtaskId ?? 'task';
    const text = (drafts[key] ?? '').trim();
    if (!text) return;
    if (await tmRun(() => axios.post(`${tm}/comments`, { text, subtask_id: subtaskId }), 'Could not post the comment.')) setDrafts(d => ({ ...d, [key]: '' }));
  };
  const liveFor = (c: { subtask_id?: string | null }) => live?.subtasks.find(x => x.id === c.subtask_id);
  const commentsFor = (c: { subtask_id?: string | null }): TComment[] => liveFor(c)?.comments ?? [];

  async function run(fn: () => Promise<{ data: { item: QAItem } } | void>, fallback: string) {
    setBusy(true); setError('');
    try { const res = await fn(); if (res) onChange(res.data.item); }
    catch (e) { setError(errorMessage(e, fallback)); }
    finally { setBusy(false); }
  }

  const patch = (body: Record<string, unknown>, fallback = 'Could not save.') => run(() => axios.patch(base, body), fallback);
  const move = (to: Stage) => patch({ stage: to, fail_note: note, remarks }, 'Could not move this item.');
  const toggle = (id: number, is_done: boolean) => run(() => axios.patch(`${base}/checks/${id}`, { is_done }), 'Could not update the check.');
  const renameCheck = async (id: number) => {
    const label = renameText.trim();
    if (!label) { setError('A check needs some text.'); return; }
    setRenaming(null);
    const check = item.checks.find(c => c.id === id);
    if (mirrored && check?.subtask_id) await tmRun(() => axios.patch(`${tm}/subtasks/${check.subtask_id}`, { title: label }), 'Could not rename the subtask in Taskmandu.');
    else await run(() => axios.patch(`${base}/checks/${id}`, { label }), 'Could not rename the check.');
  };
  const removeCheck = async (id: number) => {
    const check = item.checks.find(c => c.id === id);
    if (mirrored && check?.subtask_id) {
      if (!window.confirm(`Delete "${check.label}"? This also deletes the subtask in Taskmandu.`)) return;
      await tmRun(() => axios.delete(`${tm}/subtasks/${check.subtask_id}`), 'Could not delete the subtask in Taskmandu.');
    } else await run(() => axios.delete(`${base}/checks/${id}`), 'Could not remove the check.');
  };
  /** One at a time, so the first tick can move the item to Testing before the rest arrive. */
  const checkAll = () => run(async () => {
    for (const c of item.checks.filter(c => !c.is_done)) {
      const { data } = await axios.patch<{ item: QAItem }>(`${base}/checks/${c.id}`, { is_done: true });
      onChange(data.item);
    }
  }, 'Could not tick every check.');
  const addChecks = (labels: string[]) => run(() => axios.post(`${base}/checks`, { labels }), 'Could not add the check.');

  async function submitCheck() {
    const label = newCheck.trim();
    if (!label) return;
    setNewCheck('');
    if (mirrored) await tmRun(() => axios.post(`${tm}/subtasks`, { title: label }), 'Could not create the subtask in Taskmandu.');
    else await addChecks([label]);
  }

  function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    void run(() => axios.post(`${base}/screenshots`, form), 'Could not upload the screenshot (images up to 5MB).');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function destroy() {
    if (!window.confirm(`Delete ${item.code ?? 'this item'}? The code is not reused.`)) return;
    setBusy(true);
    try { await axios.delete(base); onDeleted(item.key); }
    catch (e) { setError(errorMessage(e, 'Could not delete.')); setBusy(false); }
  }

  const saveText = () => {
    if ((remarks || '') === (item.remarks ?? '') && (note || '') === (item.fail_note ?? '')) return;
    void patch({ remarks, fail_note: note });
  };

  const thread = (comments: TComment[], key: string) => <div className="mb-1 space-y-1 rounded-lg bg-slate-50 p-2">
    {comments.length === 0 && <p className="text-xs text-slate-500">No comments yet.</p>}
    {comments.map((c, i) => <p key={c.id || i} className="text-xs text-slate-700"><span className="font-medium">{c.author ?? 'Someone'}</span> <span className="text-slate-400">{c.at ? dateTime(c.at) : ''}</span><br/><span className="whitespace-pre-wrap break-words"><Linkify>{c.text}</Linkify></span>{(c.images ?? []).length > 0 && <span className="mt-1 flex flex-wrap gap-2">{(c.images ?? []).map((im, k) => <a key={k} href={im.url} target="_blank" rel="noreferrer"><img src={im.url} alt={im.name} loading="lazy" className="h-24 max-w-[10rem] rounded border border-slate-200 object-cover"/></a>)}</span>}</p>)}
    <div className="flex gap-2"><input className={input} placeholder="Add a comment (posts to Taskmandu)" value={drafts[key] ?? ''} onChange={e => setDrafts(d => ({ ...d, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') void addComment(key === 'task' ? null : key); }}/><button className={button} disabled={busy || !(drafts[key] ?? '').trim()} onClick={() => void addComment(key === 'task' ? null : key)}>Post</button></div>
  </div>;

  const done = item.checks.filter(c => c.is_done).length;
  const noteLabel = item.stage === 'Failed' || item.stage === 'Testing' || item.stage === 'Queue' ? 'Failure note (required to fail)' : 'Note';

  return <section className="rounded-xl border bg-white p-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-slate-700">{item.code ?? '—'}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stageClass[item.stage]}`}>{item.stage}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{item.source}</span>
        </div>
        <h3 className="mt-1 break-words text-base font-semibold text-slate-900">{item.title}</h3>
        {(item.submitted_at || item.decided_at) && <p className="mt-0.5 text-xs text-slate-500">{item.submitted_at && <>Submitted on {dateTime(item.submitted_at)}</>}{item.submitted_at && item.decided_at && ' · '}{item.decided_at && <>QA decision ({item.stage}) on {dateTime(item.decided_at)}</>}</p>}
        <p className="text-xs text-slate-500">{[item.business, item.site, item.assignee].filter(Boolean).join(' · ') || 'No business or site'}</p>
      </div>
      <button className="shrink-0 rounded-lg border px-2.5 py-1.5 text-sm text-slate-600 md:hidden" onClick={onClose}>Back</button>
    </div>

    {item.url
      ? <a href={item.url} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm text-indigo-700 hover:underline">{item.url}</a>
      : <p className="mt-2 text-sm text-amber-700">No page URL yet. Add one so the developer can open it.</p>}

    {!editing && <button className={button + ' mt-3'} onClick={() => setEditing(true)}>Edit</button>}
    {editing && <div className="mt-3 space-y-3 rounded-lg border bg-slate-50 p-3">
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Title</span><input className={input} value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block" htmlFor="qa-edit-biz"><span className="mb-1 block text-xs font-medium text-slate-600">Business</span><Combo id="qa-edit-biz" value={edit.business} groups={splitNames(businesses, projects.map(p => p.name), 'Taskmandu projects', 'Added here')} placeholder="Choose a business" customLabel="Other business…" onChange={v => setEdit(e => ({ ...e, business: v }))}/></label>
        <label className="block" htmlFor="qa-edit-site"><span className="mb-1 block text-xs font-medium text-slate-600">Website / app</span><Combo id="qa-edit-site" value={edit.site} groups={[{ label: 'Registered sites and apps', options: sites.filter(x => !edit.business || x.business === edit.business).map(x => x.name) }]} placeholder="Choose a site" customLabel="Another site…" onChange={v => setEdit(e => ({ ...e, site: v }))}/></label>
      </div>
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Page URL</span><input className={input} value={edit.url} onChange={e => setEdit({ ...edit, url: e.target.value })}/></label>
      <label className="block" htmlFor="qa-edit-assignee"><span className="mb-1 block text-xs font-medium text-slate-600">Assignee</span><Combo id="qa-edit-assignee" value={edit.assignee} groups={splitNames(members, staff, 'Taskmandu staff', 'Other names')} placeholder="Choose a person" customLabel="Someone else…" onChange={v => setEdit(e => ({ ...e, assignee: v }))}/></label>
      {isTask && <p className="text-xs text-slate-500">The title is saved to Taskmandu. Business, site, page URL and assignee apply here only; clear one to go back to the Taskmandu value.</p>}
      <div className="flex gap-2"><button className={primary} disabled={busy} onClick={async () => { setBusy(true); setError(''); try { const { title, ...rest } = edit; if (isTask && title.trim() !== item.title) await axios.patch(`${tm}/task`, { title }); const res = await axios.patch(base, isTask ? rest : edit); onChange(res.data.item); setEditing(false); } catch (e) { setError(errorMessage(e, 'Could not save.')); } finally { setBusy(false); } }}>Save</button><button className={button} onClick={() => setEditing(false)}>Cancel</button></div>
    </div>}

    {item.details.length > 0 && <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
      {item.details.map(d => {
        // Long text (the task description, notes) gets the full width and keeps its line breaks.
        const long = d.value.length > 60 || d.value.includes('\n');
        return <div key={d.label} className={long ? 'min-w-0 sm:col-span-2' : 'min-w-0'}><dt className={long ? 'text-slate-500' : 'inline text-slate-500'}>{d.label}: </dt><dd className={long ? 'whitespace-pre-wrap break-words text-slate-800' : 'inline break-words text-slate-800'}><Linkify>{d.value}</Linkify></dd></div>;
      })}
    </dl>}

    {item.stage === 'Failed' && item.fail_note && <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><div className="text-xs font-semibold uppercase tracking-wide">Failed</div><p className="mt-1 whitespace-pre-wrap break-words"><Linkify>{item.fail_note}</Linkify></p></div>}

    <div className="mt-4">
      <div className="flex items-center justify-between"><h4 className={heading}>{mirrored ? 'Taskmandu subtasks' : 'Checklist'}</h4><span className="flex items-center gap-2 text-xs text-slate-500">{done}/{item.checks.length} checked{item.stage !== 'Passed' && done < item.checks.length && <button type="button" className="rounded-md border border-slate-300 px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50" disabled={busy} onClick={() => void checkAll()}>Check all</button>}</span></div>
      <p className="text-xs text-slate-500">Ticking a subtask starts testing. Pass needs every subtask ticked{isTask ? ' and marks the task Completed in Taskmandu' : ''}.</p>
      {item.checks.length === 0 && <div className="mt-2 rounded-lg border border-dashed p-3 text-sm text-slate-600">{isTask ? 'This task has no subtasks in Taskmandu, so there is nothing to tick. Add one below to create it in Taskmandu.' : 'No checks yet. Add one below.'}</div>}
      <ul className="mt-2 space-y-1">
        {item.checks.map(c => <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
          {renaming === c.id
            ? <><input autoFocus className={input} value={renameText} onChange={e => setRenameText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void renameCheck(c.id); if (e.key === 'Escape') setRenaming(null); }}/><button className="text-xs font-medium text-indigo-700" onClick={() => void renameCheck(c.id)}>Save</button><button className="text-xs text-slate-500" onClick={() => setRenaming(null)}>Cancel</button></>
            : <>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-slate-800"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={c.is_done} disabled={busy} onChange={e => void toggle(c.id, e.target.checked)}/><span className={`break-words ${c.is_done ? 'text-slate-500 line-through' : ''}`}>{c.label}</span></label>
              <Menu label={`Actions for ${c.label}`} items={[
                { label: 'Edit', disabled: busy, onSelect: () => { setRenaming(c.id); setRenameText(c.label); } },
                { label: 'Delete', danger: true, disabled: busy, onSelect: () => { if (!mirrored || window.confirm(`Delete "${c.label}"? On a Taskmandu task it is deleted in Taskmandu too.`)) void removeCheck(c.id); } },
              ]} />
            </>}
        </li>)}
      </ul>
      {isTask && <div className="mt-2 text-xs text-slate-500">{mirrored ? 'These are the Taskmandu subtasks. Ticking is QA\'s own check; adding, renaming or deleting one here does the same in Taskmandu.' : 'This Taskmandu task is not in a project, so it has no subtasks. Its checks live only here.'} <button className="font-medium text-indigo-700 hover:underline" disabled={busy} onClick={() => void loadLive()}>Refresh from Taskmandu</button>{liveError && <span role="alert" className="ml-1 text-rose-700">{liveError}</span>}</div>}
      <div className="mt-2 flex gap-2"><input className={input} placeholder={mirrored ? "Add subtask (creates it in Taskmandu)" : "Add check"} value={newCheck} onChange={e => setNewCheck(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void submitCheck(); }}/><button className={button} disabled={busy || !newCheck.trim()} onClick={() => void submitCheck()}>Add</button></div>
    </div>

    {isTask && (() => {
      const subs = mirrored ? item.checks.filter(c => c.subtask_id) : [];
      const total = live ? live.task.comments.length + subs.reduce((n, c) => n + commentsFor(c).length, 0) : null;
      const groupHead = 'text-xs font-semibold text-slate-600';
      return <div className="mt-4">
        <h4 className={heading}>Comments{total !== null ? ` (${total})` : ''}</h4>
        <div className="mt-1 space-y-3">
          <div>
            <p className={`mb-1 ${groupHead}`}>Task{live ? ` (${live.task.comments.length})` : ''}</p>
            {live ? thread(live.task.comments, 'task') : <p className="text-xs text-slate-500">{liveError ? 'Comments unavailable.' : 'Loading from Taskmandu…'}</p>}
          </div>
          {live && subs.map(c => <details key={c.id} open={commentsFor(c).length > 0} className="group">
            <summary className={`cursor-pointer list-none break-words ${groupHead} hover:text-indigo-700`}><span aria-hidden className="mr-1 inline-block text-slate-400 transition-transform group-open:rotate-90">▸</span>{c.label} ({commentsFor(c).length})</summary>
            <div className="mt-1">{thread(commentsFor(c), c.subtask_id as string)}</div>
          </details>)}
        </div>
      </div>;
    })()}

    <div className="mt-4">
      <div className="flex items-center justify-between"><h4 className={heading}>Screenshots</h4><button className={button} disabled={busy} onClick={() => fileRef.current?.click()}>Upload</button></div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files)}/>
      {item.screenshots.length === 0
        ? <p className="mt-1 text-xs text-slate-500">No screenshots yet.</p>
        : <div className="mt-2 grid grid-cols-3 gap-2">{item.screenshots.map(s => <div key={s.id} className="group relative">
            <a href={s.url} target="_blank" rel="noreferrer"><img src={s.url} alt={s.name} className="h-20 w-full rounded-lg border object-cover"/></a>
            <button className="absolute right-1 top-1 rounded bg-white/90 px-1.5 text-xs text-rose-700 shadow" aria-label="Remove screenshot" disabled={busy} onClick={() => void run(() => axios.delete(`${base}/screenshots/${s.id}`), 'Could not remove the screenshot.')}>✕</button>
          </div>)}</div>}
    </div>

    <div className="mt-4 grid gap-3">
      <label className="block"><span className={heading}>Remarks</span><textarea className={input + ' mt-1'} rows={2} value={remarks} onChange={e => setRemarks(e.target.value)} onBlur={saveText} placeholder="Anything the next person should know"/></label>
      <label className="block"><span className={heading}>{noteLabel}</span><textarea className={input + ' mt-1'} rows={3} value={note} onChange={e => setNote(e.target.value)} onBlur={saveText} placeholder="What failed, and how to reproduce it"/></label>
    </div>

    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}

    <div className="mt-4 flex flex-wrap gap-2">
      {MOVES[item.stage].map(m => <button key={m.to + m.label} disabled={busy}
        className={m.tone === 'primary' ? primary : m.tone === 'danger' ? button + ' border-rose-300 text-rose-700 hover:bg-rose-50' : button}
        onClick={() => {
          if (item.stage === 'Failed' && m.to === 'Passed' && !window.confirm('Correct this failed QA result to Passed? The linked Taskmandu task will be marked Completed. No retest cycle will be started.')) return;
          void move(m.to);
        }}>{m.label}</button>)}
    </div>

    {/Taskmandu (was not updated|does not allow)/.test(item.history[item.history.length - 1]?.message ?? '') && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{item.history[item.history.length - 1]?.message}</p>}
    <div className="mt-4 border-t pt-3">
      <button className="text-sm font-medium text-slate-600" onClick={() => setShowHistory(v => !v)}>{showHistory ? 'Hide' : 'Show'} history ({item.history.length})</button>
      {showHistory && <ul className="mt-2 space-y-1 text-xs text-slate-600">{[...item.history].reverse().map((h, i) => <li key={i}><span className="text-slate-400">{dateTime(h.at)}</span> · {h.message}{h.by ? ` · ${h.by}` : ''}</li>)}</ul>}
      {item.kind === 'issue' && <div className="mt-3"><button className="text-xs text-rose-700 hover:underline" disabled={busy} onClick={() => void destroy()}>Delete this item</button></div>}
    </div>
  </section>;
}
