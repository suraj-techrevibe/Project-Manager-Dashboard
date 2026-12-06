import { useCallback, useEffect, useRef, useState } from 'react';
import RequestFlow, { blankDraft, type Draft } from './RequestFlow';
import RequestsIdeasPanel from './RequestsIdeasPanel';
import { completePrefill, cancelPrefill, sameName, usePrefill, type Prefill } from '../../lib/pmPrefill';
import { pmApi } from '../../lib/pmApi';
import type { PmIntake, Project } from '../../types/pm';
import { btnPrimary } from './ui/kit';

const label = (i: PmIntake): [string, string] => {
  if (i.status === 'received') return ['New · not assessed', 'bg-indigo-50 text-indigo-700'];
  if (i.status === 'needs_clarification') return ['Needs clarification', 'bg-amber-50 text-amber-800'];
  if (i.status === 'in_review') return ['Under review', 'bg-sky-50 text-sky-700'];
  if (i.status === 'approved') return ['Approved · hours reserved', 'bg-emerald-50 text-emerald-700'];
  if (i.status === 'planned') return ['In delivery', 'bg-emerald-50 text-emerald-700'];
  if (i.status === 'rejected') return ['Declined', 'bg-slate-100 text-slate-500'];
  if (i.status === 'deferred') return ['On hold', 'bg-slate-100 text-slate-500'];
  return (i.allocations?.length ? ['Hours chosen · needs approval', 'bg-amber-50 text-amber-800'] : ['Needs a plan', 'bg-indigo-50 text-indigo-700']);
};

/** Requests: a short list, and one guided screen per request (what, who and hours, make room, approve). */
export default function RequestsHome() {
  const [items, setItems] = useState<PmIntake[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<PmIntake | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft | undefined>();
  const [note, setNote] = useState<Prefill | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const incoming = usePrefill(['request']);
  const applied = useRef('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p] = await Promise.all([pmApi.intakes('request'), pmApi.projects().catch(() => null)]);
      setItems(r.data.intakes); setProjects(p?.data.projects ?? []);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // "Send to → Request" from My Action List opens the guided screen, filled in.
  useEffect(() => {
    if (!incoming || loading || applied.current === incoming.key) return;
    applied.current = incoming.key;
    const match = projects.find((p) => sameName(p.name, incoming.project)) ?? projects.find((p) => sameName(p.name, incoming.business));
    setDraft({ ...blankDraft(), title: incoming.title.slice(0, 200), description: incoming.details, source: 'self', priority: incoming.priority.toLowerCase() as Draft['priority'], due: incoming.due, linked_project_id: match?._id ?? '', project_to_create: match ? '' : incoming.project });
    setNote(incoming); setOpen('new');
  }, [incoming?.key, loading]);

  const saved = (i: PmIntake) => {
    setItems((cur) => (cur.some((x) => x.id === i.id) ? cur.map((x) => (x.id === i.id ? i : x)) : [i, ...cur]));
    if (note) { void completePrefill(note, i.title); setNote(null); }
  };
  const close = () => { if (note) { cancelPrefill(note); setNote(null); } setOpen(null); setDraft(undefined); };

  if (open) return <RequestFlow key={open === 'new' ? 'new' : open.id} intake={open === 'new' ? null : open} projects={projects} prefillDraft={open === 'new' ? draft : undefined} onSaved={saved} onClose={close} />;

  const active = items.filter((i) => !['rejected', 'deferred', 'planned'].includes(i.status));
  const rest = items.filter((i) => ['rejected', 'deferred', 'planned'].includes(i.status));
  const row = (i: PmIntake) => { const [t, c] = label(i); return (
    <button key={i.id} type="button" onClick={() => setOpen(i)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-slate-50">
      <span><b className="text-sm text-slate-900">{i.title}</b><span className="block text-xs text-slate-500">{i.client_name ? `${i.client_name} · ` : ''}{i.linked_project_name ?? i.project_to_create ?? 'Project not selected'} · from {i.source_name || i.source_type} · {i.priority}{i.requested_due_at ? ` · wanted by ${i.requested_due_at}` : ''}</span></span>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c}`}>{t}</span>
    </button>); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-base font-semibold text-slate-900">Work Inbox</h2><p className="text-xs text-slate-500">Capture client and internal requests whenever they arrive, including mid-week. Save first; estimate, check capacity and approve before committing the work.</p></div>
        <button type="button" className={btnPrimary} onClick={() => { setDraft(undefined); setOpen('new'); }}>+ Capture work</button>
      </div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">
        {loading && <p className="py-4 text-sm text-slate-500">Loading…</p>}
        {!loading && active.length === 0 && <p className="py-4 text-sm text-slate-500">No incoming work. Capture a client or internal request when it arrives.</p>}
        {active.map(row)}
      </div>
      {rest.length > 0 && <div><button type="button" className="text-sm text-slate-500 underline" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Hide' : 'Show'} finished, declined and on-hold ({rest.length})</button>{showAll && <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">{rest.map(row)}</div>}</div>}
      <div><button type="button" className="text-sm text-slate-500 underline" onClick={() => setShowOld((s) => !s)}>{showOld ? 'Hide' : 'Show'} ideas and the old request list (advanced)</button>{showOld && <div className="mt-3"><RequestsIdeasPanel /></div>}</div>
    </div>
  );
}
