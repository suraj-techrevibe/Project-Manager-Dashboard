import { useContext, useState } from 'react';
import { FilterContext, OpenItemContext, filtering, passesFilter, sortItems, JumpChip, ReasonTags, StatusBadge, isFinished, isInReview, SOURCE_LABEL, ago, dueText, type JumpFn, type OpenFn, type TickFn, type TickMap } from './shared';
import type { CheckinItem } from '@/types/pmCheckin';

function Row({ item, tick, onTick, onJump, onOpen, show, mark }: { item: CheckinItem; tick?: TickMap[string]; onTick: TickFn; onJump: JumpFn; onOpen?: OpenFn; show: 'person' | 'project'; mark?: string }) {
  const openItem = useContext(OpenItemContext);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(tick?.note ?? '');
  const last = item.nudged_at ? `Nudged ${ago(item.nudged_at)}` : item.followed_up_at ? `Followed up ${ago(item.followed_up_at)}` : null;
  const done = !!tick?.discussed_at || !!tick?.fixed_at;

  return (
    <li className={`rounded-lg border border-slate-200 bg-white p-3 ${done ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{SOURCE_LABEL[item.source]}</span>
            {mark && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${mark === 'New' ? 'bg-sky-100 text-sky-800' : 'bg-red-100 text-red-800'}`}>{mark}</span>}
            <StatusBadge item={item} />
            <ReasonTags item={item} />
          </div>
          <p className={`mt-1 text-sm font-medium text-slate-900 ${tick?.fixed_at ? 'line-through' : ''}`}>
            {item.task_ref && onOpen ? <button type="button" onClick={() => onOpen(item.task_ref!)} className="text-left hover:text-indigo-700 hover:underline">{item.title}</button> : <><button type="button" onClick={() => openItem(item)} className="text-left hover:text-indigo-700 hover:underline">{item.title}</button>{item.url && <a href={item.url} target="_blank" rel="noreferrer" className="ml-2 text-xs font-normal text-slate-400 hover:text-indigo-700" aria-label="Open the full page in a new tab">↗</a>}</>}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {show === 'project' && item.project && <JumpChip onClick={() => onJump('project', item.project!)}>{item.project}</JumpChip>}
            {show === 'person' && item.people.map((p) => <JumpChip key={p} onClick={() => onJump('team', p)}>{p}</JumpChip>)}
            {item.due && <span>Due {dueText(item.due)}</span>}
            {last && <span>· {last}</span>}
          </div>
        </div>
        <div className="pm-ticks flex items-center gap-3 text-xs text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={!!tick?.discussed_at} onChange={(e) => onTick(item, { discussed: e.target.checked })} /> Discussed
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={!!tick?.fixed_at} onChange={(e) => onTick(item, { fixed: e.target.checked })} /> Fixed
          </label>
          <button type="button" className="text-indigo-700 underline" onClick={() => setNoteOpen((v) => !v)}>{tick?.note ? 'Edit note' : '+ Note'}</button>
        </div>
      </div>
      {tick?.note && !noteOpen && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Agreed: {tick.note}</p>}
      {noteOpen && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What was agreed?" className="w-full rounded-lg border border-slate-200 p-2 text-sm" />
          <button type="button" className="self-start rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white" onClick={() => { onTick(item, { note }); setNoteOpen(false); }}>Save</button>
        </div>
      )}
    </li>
  );
}

export default function RiskList({ title, hint, items, ticks, onTick, onJump, onOpen, show, marks, hideDiscussed, hideCompleted = false, hideReview = false, collapsed = false, total, focus = false }: {
  title: string; hint?: string; items: CheckinItem[]; ticks: TickMap; onTick: TickFn; onJump: JumpFn; onOpen?: OpenFn; show: 'person' | 'project'; marks?: Record<string, string>; hideDiscussed: boolean; hideCompleted?: boolean; hideReview?: boolean; collapsed?: boolean; total?: number; focus?: boolean;
}) {
  const f = useContext(FilterContext);
  const base = sortItems(items.filter((i) => passesFilter(i, f, ticks[i.key])), f.sort);
  const shown = base.filter((i) => !(hideDiscussed && (ticks[i.key]?.discussed_at || ticks[i.key]?.fixed_at)) && !(hideCompleted && isFinished(i)) && !(hideReview && isInReview(i)));
  const count = filtering(f) ? base.length : (total ?? items.length) - (items.length - base.length);
  if (count === 0) return null;

  const list = (
    <ul className="mt-2 space-y-2">
      {shown.map((i) => <Row key={i.key} item={i} tick={ticks[i.key]} onTick={onTick} onJump={onJump} onOpen={onOpen} show={show} mark={marks?.[i.key]} />)}
      {shown.length === 0 && <li className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">Everything here is hidden by your filters.</li>}
      {!filtering(f) && total !== undefined && total > items.length && <li className="text-center text-xs text-slate-500">Showing the first {items.length} of {total}.</li>}
    </ul>
  );

  // Every section folds. `collapsed` only sets how it starts.
  return (
    <details open={!collapsed} className={`rounded-xl border border-slate-200 bg-slate-50/50 p-3 ${focus ? 'pm-focus' : ''}`}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">{title} <span className="font-normal text-slate-500">({count})</span></summary>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {list}
    </details>
  );
}
