import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import { fmtHours, sumHours } from '@/lib/taskCategories';
import type { InvByDeveloper } from '@/types/pmInvestigation';
import type { WorkloadRow } from '@/types/pm';
import { CategoryBar } from '../CategoryBadge';
import { HIDDEN_KEY, LEVELS, hoursOf, levelOf, loadHidden, overloadThreshold } from '../TeamWorkload';
import { StatTile } from '../ui/kit';

type UnestimatedTask = { card_id: number; title: string; assignee: string | null; url: string | null; project_name: string | null; status: string | null; due_at: string | null };

/** This week's work for one person, from the shared capacity number. Moving work is staged from a request's "Fit into plan" panel. */
function WeekWork({ name }: { name: string }) {
  const [items, setItems] = useState<{ source: string; id: string; title: string; project_name?: string | null; hours: number; priority?: string | null; due?: string | null; assumed: boolean }[] | null>(null);
  useEffect(() => {
    let live = true;
    pmApi.capacity({}).then((r) => { const p = Object.values(r.data.people).find((x) => x.name.toLowerCase() === name.toLowerCase()); if (live) setItems((p?.items ?? []) as never); }).catch(() => live && setItems([]));
    return () => { live = false; };
  }, [name]);
  if (!items) return <p className="text-xs text-slate-500">Loading this week's work…</p>;
  if (!items.length) return null;
  const order = ['low', 'medium', 'normal', 'high', 'critical', 'urgent'];
  const sorted = [...items].sort((a, b) => order.indexOf((a.priority ?? 'medium').toLowerCase()) - order.indexOf((b.priority ?? 'medium').toLowerCase()));
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-600">This week's work (lowest priority first). To move or defer, use Fit into plan on a request.</div>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-xs">
        {sorted.map((i) => <li key={i.source + i.id} className="flex flex-wrap gap-x-3 px-2 py-1"><b className="min-w-40 flex-1">{i.title}</b><span className="text-slate-500">{i.project_name ?? i.source} · {fmtHours(i.hours)}h{i.assumed ? ' assumed' : ''} · {i.priority ?? 'no priority'}{i.due ? ` · due ${i.due}` : ''}</span></li>)}
      </ul>
    </div>
  );
}

/** "Who can take more work?" One row per person, one bar: this week's estimated hours against capacity. */
export default function CapacityView({ workload, onOpenInvestigations }: { workload: WorkloadRow[]; onOpenInvestigations: () => void }) {
  const [hidden, setHidden] = useState<string[]>(loadHidden);
  const [showHidden, setShowHidden] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [inv, setInv] = useState<InvByDeveloper[]>([]);
  const [showMissing, setShowMissing] = useState(false);
  const [missing, setMissing] = useState<UnestimatedTask[] | null>(null);

  useEffect(() => {
    let live = true;
    pmApi.invByDeveloper().then((r) => live && setInv(r.data.developers)).catch(() => undefined);
    return () => { live = false; };
  }, [workload]);

  useEffect(() => {
    if (!showMissing) return;
    let live = true;
    pmApi.unestimated().then((r) => live && setMissing(r.data.tasks)).catch(() => live && setMissing([]));
    return () => { live = false; };
  }, [showMissing, workload]);

  const overloadAt = useMemo(() => overloadThreshold(workload), [workload]);
  const rows = useMemo(() => {
    const visible = workload.filter((w) => showHidden || w.open > 0 || !hidden.includes(w.name));
    const pct = (w: WorkloadRow) => (w.used_hours ?? w.week_hours ?? 0) / (w.capacity ?? 40);
    return [...visible].sort((a, b) => (b.open > 0 ? 1 : 0) - (a.open > 0 ? 1 : 0) || pct(b) - pct(a) || b.open - a.open);
  }, [workload, hidden, showHidden]);
  const hiddenCount = workload.filter((w) => w.open === 0 && hidden.includes(w.name)).length;

  const level = (w: WorkloadRow) => levelOf(w, overloadAt);
  const over = rows.filter((w) => ['over', 'heavy'].includes(level(w)));
  const nearly = rows.filter((w) => level(w) === 'full');
  const room = (w: WorkloadRow) => Math.max(0, (w.capacity ?? 40) - (w.used_hours ?? w.week_hours ?? 0));
  const hasRoom = rows.filter((w) => ['none', 'light'].includes(level(w)));
  const spare = Math.round(hasRoom.reduce((n, w) => n + room(w), 0));
  const noEstimate = workload.reduce((n, w) => n + (w.no_estimate ?? 0), 0);
  const invBy = new Map(inv.map((d) => [d.name, d]));

  const suggestion = useMemo(() => {
    const from = over.find((w) => (w.used_hours ?? w.week_hours ?? 0) > (w.capacity ?? 40));
    if (!from) return null;
    const to = rows.filter((w) => w.name !== from.name).sort((a, b) => room(b) - room(a))[0];
    if (!to || room(to) <= 0) return null;
    const hours = Math.max(1, Math.round(Math.min((from.week_hours ?? 0) - (from.capacity ?? 40), room(to))));
    return { from: from.name, to: to.name, hours };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const hide = (name: string) => {
    const next = [...hidden, name];
    setHidden(next);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* lasts for this visit */ }
  };
  const unhideAll = () => { setHidden([]); setShowHidden(false); try { localStorage.removeItem(HIDDEN_KEY); } catch { /* ignore */ } };

  if (!workload.length) {
    return <div className="rounded-xl border border-slate-200/80 bg-white p-6 text-sm text-slate-500">No workload data yet. Press <b>Sync now</b> on the Command center to pull tasks from Taskmandu.</div>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Over capacity" value={over.length} tone={over.length ? 'danger' : 'neutral'} hint={over.length ? over.map((w) => w.name).join(', ') : 'Nobody'} />
        <StatTile label="Nearly full" value={nearly.length} tone={nearly.length ? 'warn' : 'neutral'} hint={nearly.length ? nearly.map((w) => w.name).join(', ') : 'Nobody'} />
        <StatTile label="Can take more work" value={hasRoom.length} tone={hasRoom.length ? 'ok' : 'neutral'} hint={hasRoom.length ? `About ${spare}h spare this week` : 'Nobody has room'} />
        <StatTile label="Tasks with no estimate" value={noEstimate} tone={noEstimate ? 'warn' : 'neutral'} active={showMissing} onClick={noEstimate ? () => setShowMissing((v) => !v) : undefined} hint={noEstimate ? (showMissing ? 'Click to hide the list' : 'Click to see which. Loads may be understated') : 'All tasks estimated'} />
      </div>

      {showMissing && (
        <section className="rounded-xl border border-amber-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Tasks that need an hour estimate</h2>
          <p className="mb-3 text-xs text-slate-500">Add an estimate in Taskmandu, then sync. Until then these count as 0 hours in everyone's load.</p>
          {missing === null ? <p className="text-sm text-slate-500">Loading…</p> : missing.length === 0 ? <p className="text-sm text-slate-500">Every task has an estimate.</p> : (
            <div className="grid gap-4 md:grid-cols-2">
              {Object.entries(missing.reduce<Record<string, UnestimatedTask[]>>((g, t) => { (t.assignee ?? 'Unassigned').split(',').map((n) => n.trim()).filter(Boolean).forEach((n) => { (g[n] ??= []).push(t); }); return g; }, {}))
                .sort((a, b) => b[1].length - a[1].length)
                .map(([name, tasks]) => (
                  <div key={name}>
                    <div className="mb-1 text-xs font-semibold text-slate-700">{name} <span className="font-normal text-slate-500">({tasks.length})</span></div>
                    <ul className="space-y-1">
                      {tasks.map((t) => (
                        <li key={t.card_id} className="text-sm">
                          {t.url ? <a href={t.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">{t.title}</a> : t.title}
                          <span className="text-xs text-slate-500">{[t.project_name, t.due_at ? `due ${t.due_at}` : null].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {suggestion && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <b>Suggested rebalance:</b> move about <b>{suggestion.hours}h</b> of this week's work from <b>{suggestion.from}</b> to <b>{suggestion.to}</b>.
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Who is loaded this week</h2>
          <p className="text-xs text-slate-500">Estimated hours on tasks due by Friday (overdue included), against {workload[0].capacity ?? 40}h a week. Heaviest first.</p>
        </div>

        <div className="hidden grid-cols-[minmax(9rem,1.2fr)_minmax(10rem,2fr)_4rem_4rem_4rem_7rem] items-center gap-3 border-b border-slate-100 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-slate-400 md:grid">
          <span>Person</span><span>This week</span><span className="text-right">Open</span><span className="text-right">Overdue</span><span className="text-right">Blocked</span><span className="text-right">Status</span>
        </div>

        <ul className="divide-y divide-slate-100">
          {rows.map((w) => {
            const style = LEVELS[level(w)];
            const cap = w.capacity ?? 40;
            const pct = Math.round(((w.used_hours ?? w.week_hours ?? 0) / cap) * 100);
            const isOpen = expanded === w.name;
            const d = invBy.get(w.name);
            const week = hoursOf(w, 'week');
            const all = hoursOf(w, 'all');
            return (
              <li key={w.name} className={isOpen ? 'bg-slate-50/60' : ''}>
                <button onClick={() => setExpanded(isOpen ? null : w.name)} aria-expanded={isOpen}
                  className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left hover:bg-slate-50 md:grid-cols-[minmax(9rem,1.2fr)_minmax(10rem,2fr)_4rem_4rem_4rem_7rem]">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{w.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {w.designation ?? ''}{d ? `${w.designation ? ' · ' : ''}${d.active} investigation${d.active === 1 ? '' : 's'}` : ''}
                    </span>
                  </span>
                  <span className="order-last col-span-2 md:order-none md:col-span-1">
                    {w.open === 0 ? <span className="text-xs text-slate-400">Nothing open. Available for new work.</span> : (w.hours ?? 0) > 0 ? (
                      <>
                        <span className="block h-2 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${style.bar}`} style={{ width: `${Math.min(100, pct)}%` }} /></span>
                        <span className="mt-1 block text-xs text-slate-600">{fmtHours(w.used_hours ?? w.week_hours ?? 0)}h of {cap}h <span className="text-slate-400">({pct}%)</span></span>
                      </>
                    ) : <span className="text-xs text-slate-400">No hour estimates on their tasks</span>}
                  </span>
                  <span className="hidden text-right text-sm tabular-nums text-slate-800 md:block">{w.open}</span>
                  <span className={`hidden text-right text-sm tabular-nums md:block ${w.overdue ? 'font-semibold text-red-600' : 'text-slate-300'}`}>{w.overdue || '–'}</span>
                  <span className={`hidden text-right text-sm tabular-nums md:block ${w.blocked ? 'font-semibold text-amber-600' : 'text-slate-300'}`}>{w.blocked || '–'}</span>
                  <span className="justify-self-end"><span className={`rounded px-2 py-0.5 text-[11px] font-medium ${style.pill}`}>{style.label}</span></span>
                </button>

                {isOpen && (
                  <div className="space-y-3 border-t border-slate-100 px-4 pb-4 pt-3 text-sm">
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div><dt className="text-[11px] text-slate-500">Open tasks</dt><dd className="font-semibold text-slate-900">{w.open}{w.subtasks ? <span className="font-normal text-slate-500"> + {w.subtasks} sub-tasks</span> : null}</dd></div>
                      <div><dt className="text-[11px] text-slate-500">All open work</dt><dd className="font-semibold text-slate-900">{fmtHours(w.hours ?? 0)}h</dd></div>
                      <div><dt className="text-[11px] text-slate-500">Due today</dt><dd className="font-semibold text-slate-900">{w.due_today ?? 0}</dd></div>
                      <div><dt className="text-[11px] text-slate-500">No estimate</dt><dd className="font-semibold text-slate-900">{w.no_estimate ?? 0}</dd></div>
                    </dl>
                    {sumHours(all) > 0 && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div><div className="mb-1 text-xs font-medium text-slate-600">Kind of work, due this week</div><CategoryBar hours={week} /></div>
                        <div><div className="mb-1 text-xs font-medium text-slate-600">Kind of work, all open tasks</div><CategoryBar hours={all} /></div>
                      </div>
                    )}
                    <WeekWork name={w.name} />
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {d && <button onClick={onOpenInvestigations} className="font-medium text-indigo-700 hover:underline">{d.active} active investigation{d.active === 1 ? '' : 's'}: {d.projects.join(', ')}</button>}
                      {w.open === 0 && <button onClick={() => hide(w.name)} className="text-slate-500 underline hover:text-slate-800">Not on my team. Hide</button>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          Click a person for details. Hours are Taskmandu estimates, not timesheets. Investigations are not counted in these hours.
          {hiddenCount > 0 && <> · {hiddenCount} hidden · <button className="underline" onClick={() => setShowHidden((s) => !s)}>{showHidden ? 'hide again' : 'show'}</button> · <button className="underline" onClick={unhideAll}>reset</button></>}
        </div>
      </section>
    </div>
  );
}
