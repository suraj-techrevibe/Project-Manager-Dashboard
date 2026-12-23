import axios from 'axios';
import React, { useEffect, useState } from 'react';
import type { PmPage } from '@/lib/pmNav';
import type { TodayData } from '@/types/pm';
import {
  buildRoutine, MODES, modeOf, requiredIds, requiredItems, teamLeavesEarly, type Mode, type RoutineItem, type RoutineStep,
} from '@/lib/dailyRoutine';
import { setTicks, useRoutine } from '@/lib/routineStore';
import RoutineCatchUp from './RoutineCatchUp';

type Params = Record<string, string | null | undefined>;
type QaReview = { qa_status: string; qa_in_trigger?: boolean };

/** Live task counts (same numbers and rules as the Command Center tiles and All tasks). */
export interface ChecklistTaskCounts {
  overdue: number;
  blocked: number;
  no_owner: number;
}

const formatSync = (value?: string | null) => {
  if (!value) return 'never';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
};

const itemsOf = (step: RoutineStep) => step.groups.flatMap((g) => g.items);

export default function DailyChecklistPanel({
  today,
  taskCounts,
  scopeLabel,
  loading,
  error,
  onRetry,
  onNavigate,
}: {
  today: TodayData | null;
  taskCounts: ChecklistTaskCounts;
  /** Name of the selected business, or null for all businesses. */
  scopeLabel: string | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (page: PmPage, params?: Params) => void;
}) {
  const routine = useRoutine();
  const { ticks, day } = routine;
  const [qa, setQa] = useState<QaReview[] | null>(null);
  // Steps and plan stages the person has opened or closed by hand (or ticked in, so they don't fold under the cursor).
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const { data } = await axios.get('/pm/api/qa/task-inbox');
        if (live) setQa((data.reviews ?? []) as QaReview[]);
      } catch {
        if (live) setQa(null);
      }
    };
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, []);

  const mode = modeOf(ticks, day);
  const steps = buildRoutine(day, mode);
  const required = requiredIds(steps);
  const isDone = (s: RoutineStep) => requiredItems(s).length > 0 && requiredItems(s).every((i) => ticks[i.id]);
  const countable = steps.filter((s) => requiredItems(s).length > 0);
  const done = countable.filter(isDone).length;
  const next = countable.find((s) => !isDone(s)) ?? null;
  const early = teamLeavesEarly(day);
  const dateLabel = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  const tick = (stepKey: string, id: string, value: boolean) => {
    setOpen((o) => ({ ...o, [stepKey]: true }));
    setTicks({ [id]: value }, required);
  };
  const tickStep = (s: RoutineStep) => {
    const value = !isDone(s);
    setOpen((o) => ({ ...o, [s.n]: !value }));
    setTicks(Object.fromEntries(requiredItems(s).map((i) => [i.id, value])), required);
  };
  const chooseMode = (m: Mode) =>
    setTicks(Object.fromEntries(MODES.map((x) => [`mode_${x.key}`, x.key === m])), requiredIds(buildRoutine(day, m)));
  const reset = () => {
    setOpen({});
    setTicks(Object.fromEntries(buildRoutine(day, 'full').flatMap(itemsOf).map((i) => [i.id, false])), required);
  };

  const sync = today?.operations_summary?.sync;
  const syncAt = sync?.last_synced_at ?? today?.lastSyncedAt ?? null;
  const syncAge = syncAt ? Date.now() - new Date(syncAt).getTime() : null;
  const syncProblem =
    error ||
    sync?.error?.message ||
    sync?.warning?.message ||
    (sync && !sync.configured ? 'Taskmandu is not configured.' : null) ||
    (!today ? null : syncAge === null ? 'Taskmandu has never synced.' : syncAge > 15 * 60_000 ? 'Data is more than 15 minutes old.' : null);

  const hint = (item: RoutineItem): { text: string; bad: boolean } | null => {
    if (item.hint === 'sync') {
      if (syncProblem) return { text: `Not live: ${syncProblem.slice(0, 160)}`, bad: true };
      return today ? { text: `Synced ${formatSync(syncAt)}`, bad: false } : { text: loading ? 'Checking…' : '', bad: false };
    }
    if (item.hint === 'tasks' && today) {
      return { text: `${taskCounts.overdue} overdue, ${taskCounts.blocked} blocked${scopeLabel ? ` in ${scopeLabel}` : ''}`, bad: false };
    }
    if (item.hint === 'qa' && qa) {
      const awaiting = qa.filter((r) => r.qa_status === 'Awaiting QA' && r.qa_in_trigger).length;
      const failed = qa.filter((r) => r.qa_status === 'Failed').length;
      return { text: `${awaiting} awaiting QA, ${failed} failed`, bad: false };
    }
    return null;
  };

  const renderItem = (stepKey: string, item: RoutineItem) => {
    const h = hint(item);
    return (
      <li key={item.id} className="flex items-start gap-2">
        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 py-1">
          <input
            type="checkbox"
            checked={Boolean(ticks[item.id])}
            onChange={(e) => tick(stepKey, item.id, e.target.checked)}
            data-item={item.id}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span className="min-w-0">
            <span className={`text-sm ${ticks[item.id] ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{item.text}</span>
            {item.optional && <span className="ml-1.5 text-xs text-slate-400">(if needed)</span>}
            {item.notes?.map((n) => <span key={n} className="block text-xs text-slate-500">{n}</span>)}
            {h?.text && <span className={`block text-xs ${h.bad ? 'text-rose-600' : 'text-slate-500'}`}>{h.text}</span>}
          </span>
        </label>
        {item.hint === 'sync' && syncProblem && (
          <button type="button" onClick={onRetry} className="shrink-0 rounded-md border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50">Reload</button>
        )}
        {item.go && (
          <button type="button" onClick={() => onNavigate(item.go!)} aria-label={`Open screen for: ${item.text}`} className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50">
            Open
          </button>
        )}
      </li>
    );
  };

  const stagesFor = (s: RoutineStep) => {
    if (!s.stages) return null;
    const current = s.stages.find((st) => st.items.some((i) => !ticks[i.id]));
    return (
      <div className="mt-3 space-y-1.5">
        {s.stages.map((st) => {
          const complete = st.items.every((i) => ticks[i.id]);
          const shown = open[`stage-${st.key}`] ?? st === current;
          return (
            <div key={st.key} className={`rounded-lg border ${st === current ? 'border-indigo-300 bg-indigo-50/40' : 'border-slate-200'}`}>
              <button type="button" aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [`stage-${st.key}`]: !shown }))} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-semibold text-slate-800">
                <span>{st.title}</span>
                <span className={`text-xs font-medium ${complete ? 'text-emerald-700' : st === current ? 'text-indigo-700' : 'text-slate-400'}`}>
                  {complete ? '✓ Done' : st === current ? 'Do this one' : 'Later'}
                </span>
              </button>
              {shown && <ul className="space-y-0.5 px-3 pb-2">{st.items.map((i) => renderItem(`stage-${st.key}`, i))}</ul>}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => {
            if (!window.confirm('Untick all five stages and start a new plan?')) return;
            setOpen({});
            setTicks(Object.fromEntries(s.stages!.flatMap((st) => st.items).map((i) => [i.id, false])), required);
          }}
          className="text-xs font-semibold text-indigo-600 hover:underline"
        >
          Start a new plan
        </button>
      </div>
    );
  };

  const saveLabel = routine.save === 'saving' ? 'Saving…' : routine.save === 'retrying' ? 'Not saved yet' : routine.loaded ? 'Saved' : 'Loading…';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{done === countable.length ? 'All done for today' : `${done} of ${countable.length} steps done`}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{dateLabel}, Sydney time</p>
          </div>
          <div className="flex items-center gap-2">
            <span role="status" data-testid="save-status" className={`rounded-full px-3 py-1.5 text-xs font-semibold ${routine.save === 'retrying' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{saveLabel}</span>
            <button type="button" onClick={() => { if (window.confirm('Untick everything for today? Your strategy plan stages are kept.')) reset(); }} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">
              Reset today
            </button>
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full transition-all ${done === countable.length ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${countable.length ? (done / countable.length) * 100 : 0}%` }} />
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Kind of day">
          {MODES.map((m) => (
            <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => chooseMode(m.key)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mode === m.key ? 'bg-indigo-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
              {m.label}
            </button>
          ))}
        </div>
        {mode !== 'full' && <p className="mt-2 text-xs text-slate-500">Only steps {MODES.find((m) => m.key === mode)!.steps!.join(', ')} today.</p>}
        {early && mode === 'full' && <p className="mt-2 text-xs text-slate-500">Team leaves 10:15 pm: steps 11–13 are at 9:00, then 7–10.</p>}
        {routine.error && <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">{routine.error}</p>}
      </header>

      {next && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-indigo-200 bg-indigo-50 p-4">
          <p className="text-sm text-slate-700">Next: <b className="text-slate-900">{next.n}. {next.title}</b> at {next.time} pm</p>
          <button type="button" onClick={() => { setOpen((o) => ({ ...o, [next.n]: true })); document.getElementById(`routine-step-${next.n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Show step
          </button>
        </div>
      )}

      <ol className="space-y-2">
        {steps.map((s, i) => {
          const finished = isDone(s);
          const counted = requiredItems(s).length > 0;
          const shown = open[s.n] ?? !finished;
          const ticked = requiredItems(s).filter((item) => ticks[item.id]).length;
          return (
            <React.Fragment key={s.n}>
              {steps[i - 1]?.section !== s.section && <li className="list-none px-1 pt-3 text-sm font-bold text-slate-900">{s.section}</li>}
              <li id={`routine-step-${s.n}`} data-step={s.n} data-done={finished} className={`scroll-mt-4 rounded-xl border p-4 ${finished ? 'border-emerald-200 bg-emerald-50/40' : s === next ? 'border-indigo-300 bg-white' : 'border-slate-200 bg-white'}`}>
                <div className="flex items-start gap-3">
                  <button type="button" disabled={!counted} onClick={() => tickStep(s)} aria-label={counted ? `${finished ? 'Untick' : 'Tick'} all of step ${s.n}` : `Step ${s.n}`} title={counted ? (finished ? 'Untick this step' : 'Tick the whole step') : undefined} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${finished ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600 enabled:hover:bg-emerald-100'}`}>
                    {finished ? '✓' : s.n}
                  </button>
                  <button type="button" aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [s.n]: !shown }))} className="min-w-0 flex-1 text-left">
                    <span className={`block text-sm font-semibold ${finished ? 'text-slate-500' : 'text-slate-900'}`}>{s.title}</span>
                    <span className="block text-xs text-slate-500">
                      {s.time} pm{s.minutes ? `, ${s.minutes} min` : ''}{counted && ticked > 0 && !finished ? `, ${ticked} of ${requiredItems(s).length} ticked` : ''}
                    </span>
                  </button>
                  <span aria-hidden="true" className="shrink-0 pt-1 text-xs text-slate-400">{shown ? 'Hide' : 'Show'}</span>
                </div>
                {shown && (
                  <div className="mt-2 sm:pl-11">
                    {s.note && <p className="mb-1 text-xs text-slate-500">{s.note}</p>}
                    {s.groups.map((g, gi) => (
                      <div key={g.title ?? gi}>
                        {g.title && <p className="mt-1 text-sm font-medium text-slate-800">{g.title}:</p>}
                        <ul className={`space-y-0.5 ${g.title ? 'pl-4' : ''}`}>{g.items.map((item) => renderItem(String(s.n), item))}</ul>
                      </div>
                    ))}
                    {stagesFor(s)}
                  </div>
                )}
              </li>
            </React.Fragment>
          );
        })}
      </ol>

      <RoutineCatchUp routine={routine} />
    </div>
  );
}
