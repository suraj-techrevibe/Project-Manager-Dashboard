import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import axios from 'axios';
import ReviewPanel from './QA/ReviewPanel';
import SummaryTable from './QA/SummaryTable';
import { ItemPanel, ProjectPanel, SitePanel } from './QA/AddPanels';
import PrefillBanner from './PrefillBanner';
import { cancelPrefill, completePrefill, sameName, usePrefill, type Prefill } from '@/lib/pmPrefill';
import { setUrlParams, useUrlParam } from '../../lib/urlState';
import { button, dateTime, errorMessage, input, primary, SOURCES, STAGES, stageClass, type Payload, type QAItem, type Source, type Stage } from './QA/types';

type Panel = 'none' | 'project' | 'site' | 'item' | 'summary';

/** On large screens the list and the detail panel each scroll on their own, so the grid is exactly as tall as the window below it. */
function useFillViewport(ref: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const fit = () => {
      if (!window.matchMedia('(min-width: 1024px)').matches) { el.style.height = ''; return; }
      const top = Math.max(el.getBoundingClientRect().top, 8);
      el.style.height = `${Math.max(420, window.innerHeight - top - 12)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit, { passive: true });
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('scroll', fit); el.style.height = ''; };
  }, [ref, active]);
}
type Sort = 'newest' | 'oldest' | 'code';

const tab = (active: boolean) => (active ? primary : button);
const hasRemarks = (i: QAItem) => !!i.remarks?.trim();
const EMPTY: Payload = { items: [], sites: [], businesses: [], members: [], staff: [], projects: [], warnings: [] };
const stageTone: Record<Stage, string> = { Queue: 'text-blue-700', Testing: 'text-amber-700', Failed: 'text-rose-700', Passed: 'text-emerald-700' };

export default function QACenter() {
  const [data, setData] = useState<Payload>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('none');
  const [search, setSearch] = useState('');
  const [business, setBusiness] = useState('');
  const [site, setSite] = useState('');
  const [source, setSource] = useState<'' | Source>('');
  const [assignee, setAssignee] = useState('');
  const [stage, setStage] = useState<'' | Stage>('');
  const [sort, setSort] = useState<Sort>('newest');
  const [remarksOnly, setRemarksOnly] = useState(false);
  const [syncing, setSyncing] = useState(false);
  async function syncVerdicts() {
    setSyncing(true);
    try {
      const res = await axios.post<{ ok: boolean; lines: string[] }>('/pm/api/qa-center/apply-verdicts');
      window.alert(res.data.lines.length ? res.data.lines.join('\n') : 'Every Pass and Fail already matches Taskmandu.');
      await load(true);
    } catch { window.alert('Could not send verdicts to Taskmandu. Try again.'); } finally { setSyncing(false); }
  }
  // Temporary: send every Passed/Failed item back to the Queue for another round of QA.
  async function requeueDecided() {
    if (!window.confirm('Send every Passed and Failed item back to the Queue? Checklists will be unticked.')) return;
    setSyncing(true);
    try {
      const res = await axios.post<{ count: number }>('/pm/api/qa-center/requeue-decided');
      window.alert(`${res.data.count} item(s) sent back to the Queue.`);
      await load(true);
    } catch { window.alert('Could not send items back to the Queue. Try again.'); } finally { setSyncing(false); }
  }
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  useFillViewport(gridRef, panel !== 'summary');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await axios.get<Payload>('/pm/api/qa-center');
      setData({ ...EMPTY, ...res.data });
      setError('');
      return res.data.items;
    } catch (e) { setError(errorMessage(e, 'Could not load QA Center.')); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Refresh in the background, only while this tab is actually on screen.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && rootRef.current && rootRef.current.offsetParent !== null) void load(true);
    }, 60000);
    return () => window.clearInterval(id);
  }, [load]);

  // "QA in QA Center" from a task elsewhere (?qa_task=…): reload, then open that task's review.
  const wanted = useUrlParam('qa_task');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!wanted) return;
    setUrlParams({ qa_task: null }, { replace: true });
    clear(); setPanel('none'); setSelectedKey(null); setNotice('');
    void load(true).then(items => {
      if (!items) return;
      const hit = items.find(i => i.kind === 'task' && i.task_id === wanted);
      if (hit) setSelectedKey(hit.key);
      else setNotice('That task is not in the QA Center yet. It appears once Taskmandu has it in review; sync and try again.');
    });
  }, [wanted]);

  // "Send to…" from My Action List: open the Add QA item form, filled in.
  const incoming = usePrefill(['qa']);
  const [fromNote, setFromNote] = useState<Prefill | null>(null);
  const applied = useRef('');
  useEffect(() => {
    if (!incoming || loading || applied.current === incoming.key) return;
    applied.current = incoming.key;
    setFromNote(incoming); setSelectedKey(null); setPanel('item');
  }, [incoming?.key, loading]);
  // Closing the form (or switching to another panel) without adding drops the hand-over.
  useEffect(() => { if (fromNote && panel !== 'item') { cancelPrefill(fromNote); setFromNote(null); } }, [panel, fromNote]);

  const noteDraft = useMemo(() => {
    if (!fromNote) return undefined;
    const business = [...data.businesses, ...data.projects.map(p => p.name)].find(b => sameName(b, fromNote.business)) ?? fromNote.business;
    return {
      title: fromNote.title.slice(0, 200), business, description: fromNote.details, severity: fromNote.priority, project_name: fromNote.project,
      url: fromNote.details.match(/https?:\/\/[^\s)]+/)?.[0] ?? '',
    };
  }, [fromNote, data.businesses, data.projects]);

  const replaceItem = (item: QAItem) => setData(d => ({ ...d, items: d.items.map(i => (i.key === item.key ? item : i)) }));

  const assignees = useMemo(() => [...new Set(data.items.map(i => i.assignee).filter((v): v is string => !!v))].sort(), [data.items]);
  const siteNames = useMemo(() => [...new Set(data.items.filter(i => !business || i.business === business).map(i => i.site).filter((v): v is string => !!v))].sort(), [data.items, business]);

  // Everything except the stage filter, so the stage cards always show true counts for the other filters.
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.items.filter(i =>
      (!business || i.business === business) && (!site || i.site === site) && (!source || i.source === source) && (!assignee || i.assignee === assignee)
      && (!q || [i.code, i.title, i.business, i.site, i.url, i.assignee].some(v => (v ?? '').toLowerCase().includes(q))));
  }, [data.items, search, business, site, source, assignee]);

  const visible = useMemo(() => {
    const list = scoped.filter(i => (!stage || i.stage === stage) && (!remarksOnly || hasRemarks(i)));
    const by: Record<Sort, (a: QAItem, b: QAItem) => number> = {
      newest: (a, b) => b.updated_at.localeCompare(a.updated_at),
      oldest: (a, b) => a.updated_at.localeCompare(b.updated_at),
      code: (a, b) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }),
    };
    return [...list].sort(by[sort]);
  }, [scoped, stage, remarksOnly, sort]);

  const selected = data.items.find(i => i.key === selectedKey) ?? null;
  const counts = (s: Stage) => scoped.filter(i => i.stage === s).length;
  const remarkCount = scoped.filter(i => (!stage || i.stage === stage) && hasRemarks(i)).length;
  const filtered = !!(search || business || site || source || assignee || stage || remarksOnly);
  const scope = [business || 'All businesses', site || null, source || null, assignee || null, stage || null, remarksOnly ? 'With remarks' : null].filter(Boolean).join(' · ');

  function clear() { setSearch(''); setBusiness(''); setSite(''); setSource(''); setAssignee(''); setStage(''); setRemarksOnly(false); }
  const toggle = (p: Panel) => setPanel(cur => (cur === p ? 'none' : p));

  const form = panel === 'project'
    ? <ProjectPanel projects={data.projects} onSaved={async () => { await load(true); }} onClose={() => setPanel('none')}/>
    : panel === 'site'
    ? <SitePanel businesses={data.businesses} projects={data.projects} sites={data.sites} onSaved={async () => { await load(true); }} onClose={() => setPanel('none')}/>
    : panel === 'item'
      ? <ItemPanel key={fromNote?.key ?? 'new'} initial={noteDraft} banner={fromNote ? <PrefillBanner action="Add to queue" extra="A page URL is required." /> : null}
          members={data.members} staff={data.staff} projects={data.projects} businesses={data.businesses} sites={data.sites} onClose={() => setPanel('none')}
          onCreated={item => { if (fromNote) { void completePrefill(fromNote, item.title); setFromNote(null); } setData(d => ({ ...d, items: [item, ...d.items] })); setSelectedKey(item.key); setPanel('none'); void load(true); }}/>
      : null;

  return <div ref={rootRef} className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div role="tablist" aria-label="QA stage" className="flex flex-wrap gap-1.5">
        <button role="tab" aria-selected={stage === ''} onClick={() => setStage('')} className={`rounded-lg border px-3 py-1.5 text-sm ${stage === '' ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>All <span className="text-slate-500">{scoped.length}</span></button>
        {STAGES.map(s => <button key={s} role="tab" aria-selected={stage === s} onClick={() => setStage(cur => (cur === s ? '' : s))}
          className={`rounded-lg border px-3 py-1.5 text-sm ${stage === s ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>{s} <span className={`font-semibold ${stageTone[s]}`}>{counts(s)}</span></button>)}
        <button type="button" aria-pressed={remarksOnly} onClick={() => setRemarksOnly(v => !v)}
          className={`rounded-lg border px-3 py-1.5 text-sm ${remarksOnly ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>Remarks <span className="font-semibold text-violet-700">{remarkCount}</span></button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={tab(panel === 'summary')} aria-pressed={panel === 'summary'} onClick={() => toggle('summary')}>{panel === 'summary' ? 'Back to list' : 'Summary table'}</button>
        <details className="relative">
          <summary className={button + ' cursor-pointer list-none'}>Set up ▾</summary>
          <div className="absolute right-0 z-10 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
            <button className="block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={(e) => { toggle('project'); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }}>+ Project</button>
            <button className="block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={(e) => { toggle('site'); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }}>+ Site or app</button>
          </div>
        </details>
        <button className={button} disabled={syncing} onClick={() => void syncVerdicts()}>{syncing ? 'Sending…' : 'Send verdicts to Taskmandu'}</button>
        <button className={button} disabled={syncing} onClick={() => void requeueDecided()}>Back to queue (all decided)</button>
        <button className={button} onClick={() => void load()}>Refresh</button>
        <button className={panel === 'item' ? button : primary} aria-pressed={panel === 'item'} onClick={() => toggle('item')}>{panel === 'item' ? 'Cancel' : '+ QA item'}</button>
      </div>
    </div>

    {error && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
    {notice && <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{notice}</div>}
    {data.warnings.map(w => <div key={w} role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{w}</div>)}

    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
      <input className={input + ' col-span-2 sm:min-w-[12rem] sm:flex-1'} type="search" placeholder="Search code, title, URL" value={search} onChange={e => setSearch(e.target.value)}/>
      <select className={input + ' sm:w-auto'} aria-label="Business" value={business} onChange={e => { setBusiness(e.target.value); setSite(''); }}><option value="">All businesses</option>{data.businesses.map(b => <option key={b}>{b}</option>)}</select>
      <select className={input + ' sm:w-auto'} aria-label="Site or app" value={site} onChange={e => setSite(e.target.value)}><option value="">All sites / apps</option>{siteNames.map(s => <option key={s}>{s}</option>)}</select>
      <select className={input + ' sm:w-auto'} aria-label="Assignee" value={assignee} onChange={e => setAssignee(e.target.value)}><option value="">Everyone</option>{assignees.map(a => <option key={a}>{a}</option>)}</select>
      <select className={input + ' sm:w-auto'} aria-label="Where the item came from" value={source} onChange={e => setSource(e.target.value as '' | Source)}><option value="">Any origin</option>{SOURCES.map(s => <option key={s}>{s}</option>)}</select>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
      <span>Showing {visible.length} of {data.items.length} items{filtered ? ` · ${scope}` : ''}</span>
      <div className="flex items-center gap-2">
        <select className="rounded-lg border border-slate-300 bg-white py-1 pl-2 pr-8 text-sm" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as Sort)}><option value="newest">Recently updated</option><option value="oldest">Oldest updated</option><option value="code">QA code</option></select>
        {filtered && <button className="font-medium text-indigo-700 hover:underline" onClick={clear}>Clear filters</button>}
      </div>
    </div>

    {panel === 'summary'
      ? <SummaryTable members={data.members} items={visible} scope={scope} onChange={replaceItem}/>
      : <div ref={gridRef} className="grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:sticky lg:top-2 lg:min-h-0 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-2 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && visible.length === 0 && <div className="rounded-xl border border-dashed bg-white p-6 text-center text-sm text-slate-500">{data.items.length === 0 ? 'No QA items yet. Tasks submitted for review in Taskmandu arrive automatically (Taskmandu records these as Completed + reviewStatus: PENDING). You can also add a site or app, then a QA item.' : 'Nothing matches these filters.'}</div>}
        {visible.map(i => {
          const done = i.checks.filter(c => c.is_done).length;
          return <button key={i.key} onClick={() => { setSelectedKey(i.key); if (panel === 'project' || panel === 'site' || panel === 'item') setPanel('none'); }}
            className={`block w-full rounded-xl border bg-white p-3 text-left transition hover:border-indigo-300 ${selected?.key === i.key ? 'border-indigo-600 ring-1 ring-indigo-600' : ''}`}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-semibold text-slate-600">{i.code ?? '—'}</span><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${stageClass[i.stage]}`}>{i.stage}</span><span className="text-xs text-slate-400">{i.source}</span></div>
            <div className="mt-1 break-words text-sm font-medium text-slate-900">{i.title}</div>
            <div className="mt-0.5 truncate text-xs text-slate-500">{[i.business, i.site, i.assignee].filter(Boolean).join(' · ') || 'No business or site'}</div>
            {remarksOnly && <div className="mt-1 line-clamp-2 break-words text-xs text-violet-700">{i.remarks}</div>}
            <div className="mt-1 flex items-center justify-between text-xs text-slate-400"><span>{i.checks.length ? `${done}/${i.checks.length} checked` : 'No checks'}{i.screenshots.length ? ` · ${i.screenshots.length} shot${i.screenshots.length > 1 ? 's' : ''}` : ''}</span><span className="text-right">{i.submitted_at ? <>Submitted on {dateTime(i.submitted_at)}</> : dateTime(i.updated_at)}{i.decided_at && <><br/>{i.stage === 'Passed' ? 'Passed' : 'Failed'} on {dateTime(i.decided_at)}</>}</span></div>
          </button>;
        })}
      </div>

      {/* Desktop: side panel. Mobile: full-screen overlay. */}
      <div className="hidden md:block lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
        {form ? <div className="md:sticky md:top-4 lg:static">{form}</div> : selected
          ? <div className="md:sticky md:top-4 lg:static"><ReviewPanel members={data.members} staff={data.staff} projects={data.projects} businesses={data.businesses} sites={data.sites} item={selected} onChange={replaceItem} onClose={() => setSelectedKey(null)} onDeleted={key => { setData(d => ({ ...d, items: d.items.filter(i => i.key !== key) })); setSelectedKey(null); }}/></div>
          : <div className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">Select an item to review it.</div>}
      </div>
    </div>}

    {(form || selected) && panel !== 'summary' && <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-100 p-3 md:hidden">
      {form ?? (selected && <ReviewPanel members={data.members} staff={data.staff} projects={data.projects} businesses={data.businesses} sites={data.sites} item={selected} onChange={replaceItem} onClose={() => setSelectedKey(null)} onDeleted={key => { setData(d => ({ ...d, items: d.items.filter(i => i.key !== key) })); setSelectedKey(null); }}/>)}
    </div>}
  </div>;
}
