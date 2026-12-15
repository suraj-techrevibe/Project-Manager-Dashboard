import { TaskComposerModal } from './TaskComposer';
import Linkify from './Linkify';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import axios from 'axios';
import { setReturnTo, type PmPage } from '@/lib/pmNav';
import { pmApi } from '@/lib/pmApi';
import { startPrefill, type PrefillTarget } from '@/lib/pmPrefill';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import PersonSelect from './ui/PersonSelect';
import { ACTION_FOCUS_EVENT, takeActionFocus, type ActionFocus } from '@/lib/pmActionFocus';

type Kind = 'Action' | 'Follow-up' | 'Idea' | 'Note' | 'Rough note';
type Status = 'Open' | 'Waiting' | 'Done' | 'Archived';
type Item = {
  id: number; kind: Kind; title: string; notes: string | null; original_text: string | null;
  business: string | null; project_name: string | null; source: string;
  priority: 'High' | 'Medium' | 'Low'; starred: boolean; status: Status;
  due_date: string | null; follow_up_date: string | null; waiting_for: string | null; last_followed_up_at: string | null;
  sort_order: number | null; organised_at: string | null; sent_to: string | null; sent_at: string | null;
  created_at: string; updated_at: string; rank: number;
};
type Attention = {
  starred: number; overdue: number; due_today: number; follow_ups_due: number; waiting_no_date: number; upcoming: number;
  inbox: number; inbox_old: number; high_no_plan: number; stale: number; inbox_days: number; stale_days: number;
};
type Ev = { id: number; type: string; body: string | null; follow_up_date: string | null; created_at: string };

const api = axios.create({ baseURL: '/pm/api' });
const KINDS: Kind[] = ['Action', 'Follow-up', 'Idea', 'Note'];
const TARGET_PAGE: Record<string, PmPage> = { task: 'projects', goal: 'operations', request: 'plan-manager', idea: 'operations', minutes: 'minutes', brief: 'brief', qa: 'qa' };
const TARGET_LABEL: Record<string, string> = {
  task: 'Taskmandu task',
  goal: 'Operations goal', request: 'Operations request', idea: 'Operations idea', minutes: 'Meeting minutes action',
  brief: 'Brief to tickets', qa: 'QA item', weekly: 'Weekly plan',
};
const GROUP: Record<number, string> = {
  1: 'Starred and late', 2: 'Follow-up due', 3: 'Starred', 4: 'Has a date', 5: 'Inbox, oldest first', 6: 'Everything else', 9: 'Finished',
};
const VIEWS = [
  ['open', 'All open'], ['inbox', 'Inbox'], ['today', 'Today'], ['overdue', 'Overdue'], ['upcoming', 'Upcoming'],
  ['nodate', 'No date'], ['waiting', 'Waiting'], ['done', 'Completed'], ['archived', 'Archived'], ['all', 'Everything'],
] as const;
type View = typeof VIEWS[number][0];
type Special = null | 'starred' | 'followups' | 'waiting_nodate' | 'inbox_old' | 'stale' | 'high_noplan';

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const manualSort = (list: Item[]) => [...list].sort((a, b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity));
const day = (v: string | null) => (v ? v.slice(0, 10) : null);
const ageDays = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
/** The part of the note that is not already shown as the title. */
const rest = (i: Item): string => {
  const body = (i.notes ?? i.original_text ?? '').trim();
  if (!body || body === i.title) return '';
  return body.startsWith(i.title) ? body.slice(i.title.length).replace(/^[\s…\.]+/, '').trim() : body;
};
const isActive = (i: Item) => i.status === 'Open' || i.status === 'Waiting';
const inField = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

function Sortable({ id, enabled, className, children }: { id: number; enabled: boolean; className: string; children: (handle: (n: number) => React.ReactNode) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !enabled });
  const style = { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined, opacity: isDragging ? 0.85 : 1 };
  const handle = (n: number) => enabled ? <button type="button" {...attributes} {...listeners} aria-label="Drag to reorder" title="Drag to reorder"
    className="flex shrink-0 cursor-grab touch-none select-none flex-col items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold leading-tight text-slate-500 active:cursor-grabbing"><span aria-hidden>⠿</span><span className="tabular-nums">{n}</span></button> : null;
  return <div ref={setNodeRef} style={style} className={className}>{children(handle)}</div>;
}

export default function MyActionListPanel({ onNavigate }: { onNavigate?: (page: PmPage) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [att, setAtt] = useState<Attention | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticePage, setNoticePage] = useState<PmPage | null>(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<View>('open');
  const [special, setSpecial] = useState<Special>(null);
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const [fKind, setFKind] = useState(''); const [fPriority, setFPriority] = useState(''); const [fBusiness, setFBusiness] = useState('');
  const [fPerson, setFPerson] = useState(''); const [fFrom, setFFrom] = useState(''); const [fTo, setFTo] = useState('');
  const [review, setReview] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggleOpen = (id: number) => setExpanded((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [sortBy, setSortBy] = useState<'smart' | 'manual' | 'new' | 'old'>('smart');
  const [taskFor, setTaskFor] = useState<number | null>(null);
  // Request and idea are created right here; the other destinations still open their own page (with a Back link).
  const [quick, setQuick] = useState<{ item: Item; target: 'request' | 'idea' } | null>(null);
  const [quickForm, setQuickForm] = useState({ title: '', details: '', priority: 'medium', due: '' });
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickErr, setQuickErr] = useState('');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState({ kind: 'Action' as Kind, title: '', notes: '', business: '', project: '', priority: 'Medium' as Item['priority'], due: '', follow: '', waiting: '' });
  const [fuId, setFuId] = useState<number | null>(null);
  const [fuNote, setFuNote] = useState(''); const [fuDate, setFuDate] = useState('');
  const [histId, setHistId] = useState<number | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [projList, setProjList] = useState<string[]>([]);
  useEffect(() => {
    pmApi.projects().then((r) => { const names = Array.from(new Set(r.data.projects.map((p) => p.name).filter(Boolean))); names.sort((a, b) => a.localeCompare(b)); setProjList(names); setProjects(r.data.projects.map((p) => ({ id: String(p._id), name: p.name }))); }).catch(() => undefined);
    pmApi.employees().then((r) => setPeople(r.data.employees.map((e) => ({ id: String(e.employeeId), name: e.name })))).catch(() => undefined);
  }, []);
  const today = localToday();
  const captureRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/action-items');
      setItems(data.items ?? []); setAtt(data.attention ?? null); setError('');
    } catch { setError('Could not load your action list. Please retry.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('pm:action-items-changed', refresh);
    return () => window.removeEventListener('pm:action-items-changed', refresh);
  }, [load]);

  const replace = (item: Item) => { setItems((old) => old.map((r) => r.id === item.id ? { ...r, ...item } : r)); void load(); };
  const flash = (m: string, page: PmPage | null = null) => { setNotice(m); setNoticePage(page); window.setTimeout(() => setNotice(''), 8000); };

  const capture = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return;
    setSaving(true); setError('');
    try { await api.post('/action-items', { text: text.trim() }); setText(''); await load(); flash('Saved to your Inbox.'); captureRef.current?.focus(); }
    catch { setError('Could not save this note. Your text is still here, please try again.'); }
    finally { setSaving(false); }
  };

  const patch = async (item: Item, body: Record<string, unknown>, err = 'Could not update this item.') => {
    try { const { data } = await api.patch(`/action-items/${item.id}`, body); replace(data.item); return true; }
    catch { setError(err); return false; }
  };
  const setStatus = (item: Item, status: Status) => {
    if (status === 'Archived' && item.starred && !window.confirm('This item is starred as must-not-forget. Archive it anyway?')) return;
    void patch(item, { status });
  };

  const archiveDone = async () => {
    const n = items.filter((i) => i.status === 'Done').length;
    if (!n || !window.confirm(`Move ${n} completed item${n === 1 ? '' : 's'} to the archive?`)) return;
    try { const { data } = await api.post('/action-items/archive-done'); await load(); flash(`${data.archived} completed item${data.archived === 1 ? '' : 's'} moved to the archive.`); }
    catch { setError('Could not archive the completed items.'); }
  };

  const beginEdit = (i: Item) => {
    setEditing(i.id);
    setForm({ kind: KINDS.includes(i.kind) && i.kind !== 'Note' ? i.kind : (i.organised_at ? 'Note' : 'Action'), title: i.title, notes: rest(i), business: i.business ?? '', project: i.project_name ?? '', priority: i.priority, due: day(i.due_date) ?? '', follow: day(i.follow_up_date) ?? '', waiting: i.waiting_for ?? '' });
  };
  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    const item = items.find((i) => i.id === editing);
    if (!item || !form.title.trim()) return;
    setSaving(true);
    const ok = await patch(item, {
      kind: form.kind, title: form.title.trim(), notes: form.notes.trim() || null, business: form.business.trim() || null,
      project_name: form.project.trim() || null, priority: form.priority, due_date: form.due || null, follow_up_date: form.follow || null,
      waiting_for: form.waiting.trim() || null, organised: true,
      ...(form.waiting.trim() && item.status === 'Open' ? { status: 'Waiting' } : {}),
    }, 'Could not save your changes. Please try again.');
    setSaving(false);
    if (ok) setEditing(null);
  };

  const logFollowUp = async (item: Item) => {
    try {
      const { data } = await api.post(`/action-items/${item.id}/follow-ups`, { body: fuNote.trim() || null, follow_up_date: fuDate || null, waiting_for: item.waiting_for });
      replace(data.item); setFuId(null); setFuNote(''); setFuDate(''); if (histId === item.id) void showHistory(item, true);
      flash(fuDate ? `Follow-up logged. Next chase: ${fuDate}.` : 'Follow-up logged. No next date set.');
    } catch { setError('Could not log this follow-up.'); }
  };
  const showHistory = async (item: Item, force = false) => {
    if (histId === item.id && !force) { setHistId(null); return; }
    try { const { data } = await api.get(`/action-items/${item.id}/events`); setEvents(data.events ?? []); setHistId(item.id); }
    catch { setError('Could not load the history.'); }
  };

  const sendTo = async (item: Item, target: string) => {
    if (!target) return;
    if (target === 'task') { setTaskFor(item.id); setEditing(null); setFuId(null); return; }
    if (target === 'request' || target === 'idea') {
      setQuick({ item, target });
      setQuickForm({ title: item.title, details: [(item.notes ?? item.original_text ?? '').trim(), item.project_name && `Project: ${item.project_name}`].filter(Boolean).join('\n\n'), priority: item.priority.toLowerCase(), due: day(item.due_date) ?? '' });
      setQuickErr('');
      return;
    }
    // Open the destination's create form, filled from the note. Nothing is created or tagged until you press Create there.
    startPrefill({
      target: target as PrefillTarget, itemId: item.id, title: item.title,
      details: (item.notes ?? item.original_text ?? '').trim(), business: item.business ?? '', project: item.project_name ?? '',
      priority: item.priority, due: day(item.due_date) ?? '', waitingFor: item.waiting_for ?? '',
    });
    setReturnTo();
    onNavigate?.(TARGET_PAGE[target]);
  };

  const saveQuick = async (e: FormEvent) => {
    e.preventDefault();
    if (!quick) return;
    setQuickBusy(true); setQuickErr('');
    try {
      await pmApi.createIntake({ kind: quick.target, title: quickForm.title.trim(), description: quickForm.details.trim() || null, priority: quickForm.priority as 'low' | 'medium' | 'high' | 'critical', requested_due_at: quickForm.due || null, source_type: 'self' });
      const { data } = await api.post(`/action-items/${quick.item.id}/send`, { target: quick.target, ref: quickForm.title.trim() });
      replace(data.item);
      flash(`Saved as an Operations ${quick.target}. Your note is kept and tagged.`);
      setQuick(null);
    } catch (err) {
      setQuickErr((err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Could not save. Try again.');
    } finally { setQuickBusy(false); }
  };

  /** The note was turned into a real Taskmandu task by the shared task form: tag the note as sent. */
  const taskCreated = async (item: Item, projectName: string) => {
    try {
      const { data } = await api.post(`/action-items/${item.id}/send`, { target: 'task', ref: `${projectName || 'Standalone'}: ${item.title}` });
      replace(data.item);
    } catch { /* the task exists; only the note tag failed */ }
    flash(`Task created in Taskmandu${projectName ? ` (${projectName})` : ''}. Your note is kept and tagged.`, 'projects');
  };

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = shown.map((i) => i.id);
    const from = ids.indexOf(Number(e.active.id)); const to = ids.indexOf(Number(e.over.id));
    if (from < 0 || to < 0) return;
    const reordered = arrayMove(ids, from, to);
    const full = manualSort(items.filter(isActive)).map((i) => i.id);
    const slots = full.map((id, k) => (ids.includes(id) ? k : -1)).filter((k) => k >= 0);
    const next = [...full]; slots.forEach((slot, k) => { next[slot] = reordered[k]; });
    setItems((old) => old.map((r) => { const pos = next.indexOf(r.id); return pos >= 0 ? { ...r, sort_order: pos + 1 } : r; }));
    try { await api.post('/action-items/reorder', { ids: next }); } catch { setError('Could not save the new order.'); void load(); }
  };

  const remove = async (item: Item) => {
    if (!window.confirm('Delete this item permanently?')) return;
    try { await api.delete(`/action-items/${item.id}`); setItems((o) => o.filter((r) => r.id !== item.id)); void load(); }
    catch { setError('Could not delete this item.'); }
  };

  const matchView = useCallback((i: Item): boolean => {
    const a = isActive(i); const due = day(i.due_date); const fu = day(i.follow_up_date);
    switch (view) {
      case 'open': return a;
      case 'inbox': return a && !i.organised_at;
      case 'today': return a && (due === today || (!!fu && fu <= today));
      case 'overdue': return a && !!due && due < today;
      case 'upcoming': return a && !!due && due > today;
      case 'nodate': return a && !due && !fu;
      case 'waiting': return i.status === 'Waiting';
      case 'done': return i.status === 'Done';
      case 'archived': return i.status === 'Archived';
      default: return true;
    }
  }, [view, today]);
  const matchSpecial = useCallback((i: Item): boolean => {
    if (!special || !att) return true;
    const due = day(i.due_date); const fu = day(i.follow_up_date);
    switch (special) {
      case 'starred': return i.starred;
      case 'followups': return !!fu && fu <= today;
      case 'waiting_nodate': return i.status === 'Waiting' && !fu;
      case 'inbox_old': return !i.organised_at && ageDays(i.created_at) >= att.inbox_days;
      case 'stale': return ageDays(i.updated_at) >= att.stale_days;
      case 'high_noplan': return i.priority === 'High' && !due && !fu;
    }
  }, [special, att, today]);

  const needle = q.trim().toLowerCase();
  const businesses = useMemo(() => Array.from(new Set([...projList, ...items.map((i) => i.business).filter((name): name is string => Boolean(name))])).sort((a, b) => a.localeCompare(b)), [items, projList]);
  const base = useMemo(() => items.filter((i) => matchView(i) && matchSpecial(i)), [items, matchView, matchSpecial]);
  const visible = useMemo(() => base.filter((i) => {
    if (needle && ![i.title, i.notes, i.original_text, i.business, i.project_name, i.waiting_for, i.sent_to ? TARGET_LABEL[i.sent_to] : ''].some((s) => (s ?? '').toLowerCase().includes(needle))) return false;
    if (fKind && i.kind !== fKind && !(fKind === 'Note' && i.kind === 'Rough note')) return false;
    if (fPriority && i.priority !== fPriority) return false;
    if (fBusiness && i.business !== fBusiness) return false;
    if (fPerson && !(i.waiting_for ?? '').toLowerCase().includes(fPerson.toLowerCase())) return false;
    const d = day(i.due_date) ?? day(i.follow_up_date);
    if ((fFrom || fTo) && !d) return false;
    if (fFrom && d! < fFrom) return false;
    if (fTo && d! > fTo) return false;
    return true;
  }), [base, needle, fKind, fPriority, fBusiness, fPerson, fFrom, fTo]);
  const hidden = base.length - visible.length;
  const shown = useMemo(() => sortBy === 'smart' ? visible : sortBy === 'manual' ? manualSort(visible) : [...visible].sort((a, b) => (sortBy === 'new' ? -1 : 1) * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime())), [visible, sortBy]);
  const filtersOn = !!(needle || fKind || fPriority || fBusiness || fPerson || fFrom || fTo || special);
  const clearFilters = () => { setQ(''); setFKind(''); setFPriority(''); setFBusiness(''); setFPerson(''); setFFrom(''); setFTo(''); setSpecial(null); };

  const goSpecial = (s: Special, v: View = 'open') => { clearFilters(); setView(v); setSpecial(s); };
  // Opened from another page (Today) with a filter: apply it on arrival, and again whenever it is asked for while mounted.
  useEffect(() => {
    const apply = (f: ActionFocus | null) => { if (f) goSpecial(f.special, f.view); };
    apply(takeActionFocus());
    const on = (e: Event) => { takeActionFocus(); apply((e as CustomEvent<ActionFocus>).detail); };
    window.addEventListener(ACTION_FOCUS_EVENT, on);
    return () => window.removeEventListener(ACTION_FOCUS_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const count = (v: View) => items.filter((i) => { const a = isActive(i); const due = day(i.due_date); const fu = day(i.follow_up_date);
    return v === 'inbox' ? a && !i.organised_at : v === 'overdue' ? a && !!due && due < today : v === 'today' ? a && (due === today || (!!fu && fu <= today)) : v === 'waiting' ? i.status === 'Waiting' : v === 'open' ? a : false; }).length;

  const chips: { key: Special; label: string; n: number; tone: string }[] = att ? [
    { key: 'starred', label: 'Starred, unfinished', n: att.starred, tone: 'amber' },
    { key: null, label: 'Overdue', n: att.overdue, tone: 'rose' },
    { key: 'followups', label: 'Follow-ups due', n: att.follow_ups_due, tone: 'rose' },
    { key: 'waiting_nodate', label: 'Waiting, no follow-up date', n: att.waiting_no_date, tone: 'amber' },
    { key: 'inbox_old', label: `Inbox older than ${att.inbox_days} days`, n: att.inbox_old, tone: 'amber' },
    { key: 'high_noplan', label: 'High priority, no plan', n: att.high_no_plan, tone: 'amber' },
    { key: 'stale', label: `Not looked at for ${att.stale_days} days`, n: att.stale, tone: 'slate' },
  ] : [];
  const tapChip = (c: typeof chips[number]) => c.label === 'Overdue' ? goSpecial(null, 'overdue') : goSpecial(c.key);

  const reviewRows: { q: string; n: number; go: () => void; names: string[] }[] = att ? [
    { q: '1. What is overdue?', n: att.overdue, go: () => goSpecial(null, 'overdue'), names: items.filter((i) => isActive(i) && day(i.due_date) && day(i.due_date)! < today).slice(0, 3).map((i) => i.title) },
    { q: '2. What must I do today?', n: att.due_today, go: () => goSpecial(null, 'today'), names: items.filter((i) => isActive(i) && day(i.due_date) === today).slice(0, 3).map((i) => i.title) },
    { q: '3. Who do I need to follow up with?', n: att.follow_ups_due + att.waiting_no_date, go: () => goSpecial('followups'), names: items.filter((i) => isActive(i) && i.waiting_for && (!day(i.follow_up_date) || day(i.follow_up_date)! <= today)).slice(0, 3).map((i) => `${i.waiting_for}: ${i.title}`) },
    { q: '4. What important things are coming up?', n: att.upcoming, go: () => goSpecial(null, 'upcoming'), names: items.filter((i) => isActive(i) && day(i.due_date) && day(i.due_date)! > today).slice(0, 3).map((i) => i.title) },
    { q: '5. What new notes have I not organised?', n: att.inbox, go: () => goSpecial(null, 'inbox'), names: items.filter((i) => isActive(i) && !i.organised_at).slice(0, 3).map((i) => i.title) },
    { q: '6. What have I forgotten to review?', n: att.stale, go: () => goSpecial('stale'), names: items.filter((i) => isActive(i) && ageDays(i.updated_at) >= att.stale_days).slice(0, 3).map((i) => i.title) },
  ] : [];

  const showGroups = view === 'open' && !needle && sortBy === 'smart';
  const manual = sortBy === 'manual';
  let lastRank = -1;

  return <div className="min-w-0 max-w-full space-y-4">
    <form onSubmit={capture} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <label htmlFor="al-capture" className="mb-1 block text-sm font-semibold text-slate-900">Write anything down</label>
      <textarea id="al-capture" ref={captureRef} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={5000}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void capture(); } }}
        placeholder="Boss said check checkout with Ashim… no need to pick a category, date or priority."
        className={`${inField} w-full`} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">It goes to your Inbox. Sort it later with Organise or Send to…</p>
        <button disabled={saving || !text.trim()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save to Inbox'}</button>
      </div>
    </form>

    {notice && <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><span>{notice}</span>{noticePage && onNavigate && <button type="button" onClick={() => onNavigate(noticePage)} className="rounded-md bg-white px-2 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">Open it</button>}</p>}
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

    <section aria-label="Needs attention" className="min-w-0 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-900">Needs attention</h2>
        <button type="button" onClick={() => setReview((v) => !v)} aria-expanded={review} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">{review ? 'Hide daily review' : 'Daily review'}</button></div>
      <div className="mt-2 flex flex-wrap gap-2">
        {chips.filter((c) => c.n > 0).map((c) => <button key={c.label} type="button" onClick={() => tapChip(c)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${c.tone === 'rose' ? 'bg-rose-50 text-rose-800 ring-rose-200' : c.tone === 'amber' ? 'bg-white text-amber-800 ring-amber-300' : 'bg-white text-slate-700 ring-slate-300'}`}><span className="tabular-nums">{c.n}</span> {c.label}</button>)}
        {att && chips.every((c) => c.n === 0) && <span className="text-sm text-emerald-700">All clear. Nothing is overdue, waiting without a date, or sitting unsorted.</span>}
      </div>
      {review && <ol className="mt-3 grid gap-2 sm:grid-cols-2">{reviewRows.map((r) => <li key={r.q} className="min-w-0 rounded-xl bg-white p-3 ring-1 ring-slate-200">
        <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-800">{r.q}</p><button type="button" onClick={r.go} disabled={r.n === 0} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold tabular-nums text-slate-700 disabled:opacity-50">{r.n} · Open</button></div>
        {r.names.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-slate-500">{r.names.map((n, k) => <li key={k} className="truncate">• {n}</li>)}</ul>}
      </li>)}</ol>}
    </section>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 shadow-sm">
      <div className="min-w-0 space-y-3 border-b border-slate-200 p-3">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Views">
          {VIEWS.map(([k, label]) => { const n = count(k); return <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => { setView(k); setSpecial(null); }}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${view === k ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>{label}{(k === 'inbox' || k === 'overdue' || k === 'waiting' || k === 'today') && n > 0 ? ` (${n})` : ''}</button>; })}
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="search" aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search everything you wrote…" className={`${inField} min-w-0 flex-1`} />
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700">{more ? 'Fewer filters' : 'More filters'}</button>
        </div>
        {more && <div className="grid gap-2 sm:grid-cols-3">
          <select aria-label="Sort by" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className={inField}><option value="smart">Sort: priority order (default)</option><option value="manual">Sort: my order (drag to arrange)</option><option value="new">Sort: created, newest first</option><option value="old">Sort: created, oldest first</option></select>
          <select aria-label="Type" value={fKind} onChange={(e) => setFKind(e.target.value)} className={inField}><option value="">Any type</option>{KINDS.map((k) => <option key={k}>{k}</option>)}</select>
          <select aria-label="Priority" value={fPriority} onChange={(e) => setFPriority(e.target.value)} className={inField}><option value="">Any priority</option><option>High</option><option>Medium</option><option>Low</option></select>
          <select aria-label="Business" value={fBusiness} onChange={(e) => setFBusiness(e.target.value)} className={inField}><option value="">Any business</option>{businesses.map((b) => <option key={b}>{b}</option>)}</select>
          <input aria-label="Person waited on" value={fPerson} onChange={(e) => setFPerson(e.target.value)} placeholder="Waiting for (name)" className={inField} />
          <label className="flex items-center gap-2 text-xs text-slate-500">From<input type="date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} className={`${inField} min-w-0 flex-1`} /></label>
          <label className="flex items-center gap-2 text-xs text-slate-500">To<input type="date" value={fTo} onChange={(e) => setFTo(e.target.value)} className={`${inField} min-w-0 flex-1`} /></label>
        </div>}
        {view === 'done' && items.some((i) => i.status === 'Done') && <button type="button" onClick={() => void archiveDone()} className="mb-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">Archive all completed ({items.filter((i) => i.status === 'Done').length})</button>}
        <p className="text-xs text-slate-500">Showing {visible.length} of {items.filter(isActive).length} unfinished{view === 'done' || view === 'archived' || view === 'all' ? ' (plus finished items in this view)' : ''}.
          {filtersOn && hidden >= 0 && <> Filters are on. <button type="button" onClick={clearFilters} className="font-semibold text-indigo-700 underline">Clear filters</button></>}</p>
      </div>

      {loading ? <p className="p-6 text-sm text-slate-500">Loading your items…</p> : shown.length === 0 ? <div className="p-8 text-center"><p className="font-medium text-slate-700">Nothing in this view.</p><p className="mt-1 text-sm text-slate-500">{filtersOn ? 'A filter may be hiding items. Clear filters to see everything.' : 'Write something down above whenever it comes to mind.'}</p></div> :
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}><SortableContext items={shown.map((i) => i.id)} strategy={rectSortingStrategy}>{manual && <p className="px-4 pt-3 text-xs text-slate-500">My order: drag the ⠿ handle to arrange. Work from number 1 downwards. New notes join the end.</p>}<div className="grid grid-cols-1 gap-3 p-3 sm:p-4 lg:grid-cols-2">{shown.map((i, idx) => {
          const due = day(i.due_date); const fu = day(i.follow_up_date);
          const late = isActive(i) && !!due && due < today; const fuDue = isActive(i) && !!fu && fu <= today;
          const head = showGroups && i.rank !== lastRank ? GROUP[i.rank] : null; lastRank = i.rank;
          return <Sortable key={i.id} id={i.id} enabled={manual && isActive(i)} className={`min-w-0 ${editing === i.id || fuId === i.id || taskFor === i.id ? 'lg:col-span-2' : ''}`}>{(handle) => <>
            {head && <p className="mb-1 mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{head}</p>}
            <article className={`rounded-xl border border-l-4 border-slate-200 bg-white p-4 shadow-sm ${i.priority === 'High' ? 'border-l-rose-500' : i.priority === 'Medium' ? 'border-l-amber-400' : 'border-l-slate-300'} ${!isActive(i) ? 'opacity-70' : ''}`}>
              <div className="flex items-start gap-2">
                {handle(idx + 1)}
                <button type="button" onClick={() => void patch(i, { starred: !i.starred })} aria-pressed={i.starred} aria-label={i.starred ? 'Remove star' : 'Star as must-not-forget'} title="Must not forget"
                  className={`shrink-0 rounded-md px-1 text-xl leading-none ${i.starred ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'}`}>{i.starred ? '★' : '☆'}</button>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    {!i.organised_at && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-700">Inbox · {ageDays(i.created_at)}d</span>}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">{i.kind === 'Rough note' ? 'Note' : i.kind}</span>
                    {i.status === 'Waiting' && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-700">Waiting{i.waiting_for ? ` for ${i.waiting_for}` : ''}</span>}
                    {late && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700">Overdue</span>}
                    {fuDue && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700">Follow up now</span>}
                    {i.sent_to && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Sent to {TARGET_LABEL[i.sent_to]}</span>}
                  </div>
                  {(() => { const more = rest(i); const open = expanded.has(i.id); const long = i.title.length > 90 || more.length > 0;
                    return <>
                      <h3 className={`break-words font-semibold [overflow-wrap:anywhere] ${open ? '' : 'line-clamp-2'} ${i.status === 'Done' ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{i.title}</h3>
                      {more && <p className={`mt-1 whitespace-pre-wrap break-words text-sm text-slate-600 [overflow-wrap:anywhere] ${open ? '' : 'line-clamp-2'}`}><Linkify>{more}</Linkify></p>}
                      {long && <button type="button" onClick={() => toggleOpen(i.id)} className="mt-1 text-xs font-semibold text-indigo-700">{open ? 'Show less' : 'Show more'}</button>}
                    </>; })()}
                  <p className="mt-2 text-xs text-slate-500">{[i.business, i.project_name, due ? `Due ${due}` : null, fu ? `Follow up ${fu}` : null, i.last_followed_up_at ? `Last followed up ${day(i.last_followed_up_at)}` : null, i.priority !== 'Medium' ? `${i.priority} priority` : null].filter(Boolean).join(' · ') || 'No dates or details yet'}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => beginEdit(i)} className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white">{i.organised_at ? 'Edit' : 'Organise'}</button>
                {isActive(i) && <button type="button" onClick={() => { setFuId(fuId === i.id ? null : i.id); setFuNote(''); setFuDate(''); }} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Followed up</button>}
                {isActive(i) && <select aria-label={`Send ${i.title} to`} value="" onChange={(e) => void sendTo(i, e.target.value)} className="rounded-lg border border-slate-200 bg-white py-1.5 pl-2 pr-7 text-xs">
                  <option value="">Send to…</option>{Object.entries(TARGET_LABEL).filter(([k]) => k !== 'weekly').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
                <select aria-label={`Status for ${i.title}`} value={i.status} onChange={(e) => setStatus(i, e.target.value as Status)} className="rounded-lg border border-slate-200 bg-white py-1.5 pl-2 pr-7 text-xs"><option>Open</option><option>Waiting</option><option>Done</option><option>Archived</option></select>
                <button type="button" onClick={() => void showHistory(i)} className="rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-50">History</button>
                <button type="button" onClick={() => void remove(i)} className="ml-auto rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-600">Delete</button>
              </div>
              {fuId === i.id && <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
                <p className="text-sm font-semibold text-slate-800">Log a follow-up{i.waiting_for ? ` with ${i.waiting_for}` : ''}</p>
                <textarea value={fuNote} onChange={(e) => setFuNote(e.target.value)} rows={2} placeholder="What happened? (optional)" className={`${inField} mt-2 w-full`} />
                <div className="mt-2 flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-xs text-slate-600">Next follow-up<input type="date" value={fuDate} onChange={(e) => setFuDate(e.target.value)} className={inField} /></label>
                  <button type="button" onClick={() => void logFollowUp(i)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">Save follow-up</button>
                  <button type="button" onClick={() => setFuId(null)} className="text-xs text-slate-500">Cancel</button></div>
                <p className="mt-2 text-xs text-slate-500">This does not close the item. Mark it Done yourself when it is resolved.</p>
              </div>}
              {histId === i.id && <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <li>Written {day(i.created_at)}</li>
                {events.map((e) => <li key={e.id}>{day(e.created_at)} · {e.type === 'sent' ? e.body : `Followed up${e.body ? `: ${e.body}` : ''}${e.follow_up_date ? ` (next ${day(e.follow_up_date)})` : ''}`}</li>)}
                {i.original_text && i.original_text.trim() !== i.title && <li className="whitespace-pre-wrap border-t border-slate-200 pt-1 [overflow-wrap:anywhere]">Original text: <Linkify>{i.original_text}</Linkify></li>}
              </ul>}
              {taskFor === i.id && (() => {
                const low = (v?: string | null) => (v ?? '').trim().toLowerCase();
                const match = projects.find((p) => low(p.name) === low(i.project_name)) ?? projects.find((p) => low(p.name) === low(i.business));
                // "Waiting for" is who it is with, so that person is the assignee: exact name, else a unique first-name match.
                const wf = low(i.waiting_for); const firstHits = wf ? people.filter((p) => low(p.name).split(' ')[0] === wf.split(' ')[0]) : [];
                const who = wf ? (people.find((p) => low(p.name) === wf) ?? (firstHits.length === 1 ? firstHits[0] : undefined)) : undefined;
                const body = [rest(i) || i.original_text || '', i.original_text && rest(i) && i.original_text.trim() !== (i.notes ?? '').trim() && !rest(i).includes(i.original_text.trim()) ? `Original text: ${i.original_text.trim()}` : ''].filter(Boolean).join('\n\n');
                return <TaskComposerModal heading="Create a Taskmandu task from your note" onClose={() => setTaskFor(null)}
                  initial={[{ title: i.title, description: body, ...(who ? { assigneeId: who.id } : {}), priority: i.priority === 'High' ? 'High' : i.priority === 'Low' ? 'Low' : 'Medium', dueDate: day(i.due_date) ?? day(i.follow_up_date) ?? '', ...(match ? { projectId: match.id, projectName: match.name, projectConfirmed: true } : {}) }]}
                  maxTasks={1} onCreated={({ results, tickets }) => { if (results[0]?.ok) void taskCreated(i, tickets[0]?.projectName ?? ''); }} />;
              })()}
              {editing === i.id && <form onSubmit={saveEdit} className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                <div className="flex gap-1.5">{KINDS.map((k) => <button key={k} type="button" onClick={() => setForm({ ...form, kind: k })} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${form.kind === k ? 'bg-white text-indigo-700 ring-1 ring-indigo-300' : 'bg-white/60 text-slate-500'}`}>{k}</button>)}</div>
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={200} aria-label="Title" className={`${inField} mt-2 w-full`} />
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} aria-label="Details" placeholder="Details" className={`${inField} mt-2 w-full`} />
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <select aria-label="Business" value={form.business} onChange={(e) => setForm({ ...form, business: e.target.value, project: '' })} className={inField}><option value="">No business</option>{[...new Set([...projList, form.business].filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((b) => <option key={b}>{b}</option>)}</select>
                  <select aria-label="Project" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })} className={inField}><option value="">No project</option>{[...new Set([...projList, form.project].filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((p) => <option key={p}>{p}</option>)}</select>
                  <select aria-label="Priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Item['priority'] })} className={inField}><option>High</option><option>Medium</option><option>Low</option></select>
                  <label className="flex items-center gap-2 text-xs text-slate-500">Due<input type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} className={`${inField} min-w-0 flex-1`} /></label>
                  <label className="flex items-center gap-2 text-xs text-slate-500">Follow up<input type="date" value={form.follow} onChange={(e) => setForm({ ...form, follow: e.target.value })} className={`${inField} min-w-0 flex-1`} /></label>
                  <PersonSelect value={form.waiting} onChange={(waiting) => setForm({ ...form, waiting })} extra={items.map((item) => item.waiting_for ?? '').filter(Boolean)} placeholder="Waiting for (person)" ariaLabel="Waiting for person" className={inField} />
                </div>
                <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">Cancel</button><button disabled={saving || !form.title.trim()} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button></div>
              </form>}
            </article>
          </>}</Sortable>;
        })}</div></SortableContext></DndContext>}
    </section>
    {quick && (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-3" role="dialog" aria-modal="true" aria-label={`New ${quick.target}`} onMouseDown={(e) => { if (e.target === e.currentTarget) setQuick(null); }}>
        <form onSubmit={saveQuick} className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-4 shadow-2xl">
          <h3 className="text-base font-semibold text-slate-900">New Operations {quick.target}</h3>
          <input value={quickForm.title} onChange={(e) => setQuickForm({ ...quickForm, title: e.target.value })} required maxLength={200} aria-label="Title" className={`${inField} w-full`} />
          <textarea value={quickForm.details} onChange={(e) => setQuickForm({ ...quickForm, details: e.target.value })} rows={5} aria-label="Details" className={`${inField} w-full`} />
          <div className="grid gap-2 sm:grid-cols-2">
            <select aria-label="Priority" value={quickForm.priority} onChange={(e) => setQuickForm({ ...quickForm, priority: e.target.value })} className={inField}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select>
            <label className="flex items-center gap-2 text-xs text-slate-500">Due<input type="date" value={quickForm.due} onChange={(e) => setQuickForm({ ...quickForm, due: e.target.value })} className={`${inField} min-w-0 flex-1`} /></label>
          </div>
          {quickErr && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{quickErr}</p>}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setQuick(null)} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="submit" disabled={quickBusy || !quickForm.title.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{quickBusy ? 'Saving…' : 'Create'}</button>
          </div>
        </form>
      </div>
    )}
  </div>;
}
