import { useCallback, useEffect, useMemo, useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import { CHECKIN_NAME } from '@/lib/pmNav';
import { btnChip, btnSecondary, EmptyState, Notice } from '../ui/kit';
import ProjectView from './ProjectView';
import RiskList from './RiskList';
import TeamView from './TeamView';
import TaskModal from './TaskModal';
import { FilterContext, LEVEL_TONE, SOURCE_GROUPS, type JumpFn, type TickFn } from './shared';
import type { CheckinData, CheckinSeen, CheckinTick } from '@/types/pmCheckin';

const DOT: Record<string, string> = { danger: 'bg-red-500', warn: 'bg-amber-400', ok: 'bg-emerald-500', neutral: 'bg-slate-300' };

/** Read-only briefing for before a meeting. The only things it writes are the Discussed / Fixed ticks and notes. */
export default function CheckinPage() {
  const [data, setData] = useState<CheckinData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'team' | 'project'>('team');
  const [pick, setPick] = useState<{ team?: string; project?: string }>({});
  const [hideDiscussed, setHide] = useState(false);
  const [hideCompleted, setHideDone] = useState(false);
  const [hideReview, setHideReview] = useState(false);
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [showUnlinked, setShowUnlinked] = useState(false);
  const [open, setOpen] = useState<{ project_id: string; task_id: string } | null>(null);
  const [seen, setSeen] = useState<Record<string, CheckinSeen>>({});
  const [ticks, setTicks] = useState<Record<string, CheckinTick | undefined>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const { data: d } = await pmApi.checkin();
      setData(d);
      setTicks({ ...(d.ticks ?? {}) });
      setSeen({ ...(d.seen ?? {}) });
    } catch (e: any) {
      setErr(e?.response?.data?.message ?? e?.message ?? 'Could not load.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const onTick: TickFn = async (item, patch) => {
    const key = item.key;
    const body: Parameters<typeof pmApi.checkinTick>[0] = { source: item.source, source_id: item.source_id, ...patch };
    if (item.source === 'action' && patch.fixed) {
      if (!window.confirm('This closes the item in your Action List (marks it Done). Continue?')) return;
      body.confirm = true;
    }
    const before = ticks[key];
    const now = new Date().toISOString();
    setTicks((t) => {
      const cur = t[key] ?? { discussed_at: null, fixed_at: null, note: null };
      return { ...t, [key]: {
        discussed_at: patch.discussed === undefined ? cur.discussed_at : patch.discussed ? cur.discussed_at ?? now : null,
        fixed_at: patch.fixed === undefined ? cur.fixed_at : patch.fixed ? cur.fixed_at ?? now : null,
        note: patch.note === undefined ? cur.note : patch.note || null,
      } };
    });
    try {
      const { data: r } = await pmApi.checkinTick(body);
      setTicks((t) => ({ ...t, [key]: r.tick ?? undefined }));
    } catch (e: any) {
      setTicks((t) => ({ ...t, [key]: before }));
      setErr(e?.response?.data?.error ?? e?.response?.data?.message ?? 'Could not save the tick.');
    }
  };

  const onSeen = (v: 'team' | 'project', name: string, s: CheckinSeen) => setSeen((x) => ({ ...x, [`${v}:${name}`]: s }));
  const onReset = (keys: string[]) => setTicks((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, keys.includes(k) && v ? { ...v, discussed_at: null } : v])));

  const onJump: JumpFn = (v, name) => { setView(v); setPick((p) => ({ ...p, [v]: name })); window.scrollTo({ top: 0 }); };

  const people = data?.team ?? [];
  const projects = data?.projects ?? [];
  const person = useMemo(() => people.find((p) => p.name === pick.team) ?? people[0], [people, pick.team]);
  const project = useMemo(() => projects.find((p) => p.name === pick.project) ?? projects[0], [projects, pick.project]);
  const list = view === 'team' ? people : projects;
  const selected = view === 'team' ? person?.name : project?.name;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" role="tablist" aria-label={`${CHECKIN_NAME} view`}>
          <button role="tab" aria-selected={view === 'team'} className={btnChip(view === 'team')} onClick={() => setView('team')}>By team</button>
          <button role="tab" aria-selected={view === 'project'} className={btnChip(view === 'project')} onClick={() => setView('project')}>By project</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={hideDiscussed} onChange={(e) => setHide(e.target.checked)} /> Hide discussed
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={hideCompleted} onChange={(e) => setHideDone(e.target.checked)} /> Hide completed
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={hideReview} onChange={(e) => setHideReview(e.target.checked)} /> Hide in review
          </label>
          <button className={btnSecondary} onClick={() => void load()} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Show</span>
        {SOURCE_GROUPS.map((g) => (
          <button key={g.key} type="button" aria-pressed={groups.has(g.key)} className={btnChip(groups.has(g.key))}
            onClick={() => setGroups((s) => { const n = new Set(s); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n; })}>{g.label}</button>
        ))}
        {groups.size > 0 && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setGroups(new Set())}>All</button>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, project, person" className="ml-auto w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm sm:w-64" aria-label="Search items" />
      </div>

      {err && <Notice tone="danger">{err}</Notice>}
      {!data && !err && <p className="text-sm text-slate-500">Loading…</p>}

      {data && (
        <FilterContext.Provider value={{ groups, q }}>
          {list.length === 0 ? (
            <EmptyState title="Nothing to show yet">Sync Taskmandu from Today, then refresh. Items appear here once they can be linked to a person or a project.</EmptyState>
          ) : (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label={view === 'team' ? 'People' : 'Projects'}>
              {list.map((x) => (
                <button key={x.name} role="tab" aria-selected={x.name === selected} onClick={() => setPick((p) => ({ ...p, [view]: x.name }))}
                  className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition ${x.name === selected ? 'border-indigo-600 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                  <span className={`h-2 w-2 rounded-full ${DOT[LEVEL_TONE[x.level]]}`} aria-hidden />
                  {x.name}
                  <span className="text-xs font-normal text-slate-500">{x.level}</span>
                </button>
              ))}
            </div>
          )}

          {view === 'team' && person && <TeamView person={person} ticks={ticks} onTick={onTick} onJump={onJump} onOpen={setOpen} hideDiscussed={hideDiscussed} hideCompleted={hideCompleted} hideReview={hideReview} onSeen={onSeen} onReset={onReset} seen={seen[`team:${person.name}`]} />}
          {view === 'project' && project && <ProjectView project={project} ticks={ticks} onTick={onTick} onJump={onJump} onOpen={setOpen} hideDiscussed={hideDiscussed} hideCompleted={hideCompleted} hideReview={hideReview} onSeen={onSeen} onReset={onReset} seen={seen[`project:${project.name}`]} />}

          {data.unlinked.count > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <button type="button" className="font-medium underline" onClick={() => setShowUnlinked((v) => !v)}>
                {data.unlinked.count} item{data.unlinked.count === 1 ? '' : 's'} could not be linked to a person or project
              </button>
              {showUnlinked && (
                <div className="mt-3 text-slate-900">
                  <RiskList title="Not linked" hint="Fix the name on the item, or add the person or project, and it will appear above." items={data.unlinked.items} ticks={ticks} onTick={onTick} onJump={onJump} onOpen={setOpen} show="person" hideDiscussed={false} />
                  <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                    {data.unlinked.items.filter((i) => i.person_raw || i.project_raw).slice(0, 30).map((i) => <li key={i.key}>{i.title}: {[i.person_raw && `person "${i.person_raw}"`, i.project_raw && `project "${i.project_raw}"`].filter(Boolean).join(', ')} not recognised</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </FilterContext.Provider>
      )}
      {open && <TaskModal projectId={open.project_id} taskId={open.task_id} onClose={(changed) => { setOpen(null); if (changed) void load(); }} />}
    </div>
  );
}
