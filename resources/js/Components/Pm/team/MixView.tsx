import { useEffect, useMemo, useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import { visitPm } from '@/lib/pmNav';
import { CATEGORIES, CATEGORY_STYLE, addHours, emptyHours, fmtHours, sumHours } from '@/lib/taskCategories';
import type { TaskCategory, WorkloadProject, WorkloadRow } from '@/types/pm';
import { CategoryBar } from '../CategoryBadge';
import { hoursOf, type Mode } from '../TeamWorkload';
import { StatTile, btnChip } from '../ui/kit';

const selectCls = 'rounded-lg border border-slate-200 bg-white py-1.5 pl-2.5 pr-7 text-sm text-slate-700 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400';

/** "What kind of work is the team doing?" Hours split into Development, Research, QA and Maintenance. */
export default function MixView({ workload }: { workload: WorkloadRow[] }) {
  const [mode, setMode] = useState<Mode>('week');
  const [project, setProject] = useState('');
  const [category, setCategory] = useState<TaskCategory | ''>('');
  const [projects, setProjects] = useState<WorkloadProject[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [filtered, setFiltered] = useState<WorkloadRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    pmApi.workload().then(({ data }) => { if (live) { setProjects(data.projects); setReviewCount(data.review_count); } }).catch(() => undefined);
    return () => { live = false; };
  }, [workload]);

  useEffect(() => {
    if (!project && !category) { setFiltered(null); setError(null); return; }
    let live = true;
    pmApi.workload({ project_id: project || undefined, category: category || undefined })
      .then(({ data }) => { if (live) { setFiltered(data.workload); setError(null); } })
      .catch(() => live && setError("Couldn't apply the filter."));
    return () => { live = false; };
  }, [project, category, workload]);

  const rows = (project || category) && filtered ? filtered : workload;
  const totals = useMemo(() => rows.reduce((t, w) => addHours(t, hoursOf(w, mode)), emptyHours()), [rows, mode]);
  const total = sumHours(totals);
  const people = rows.filter((w) => sumHours(hoursOf(w, mode)) > 0).sort((a, b) => sumHours(hoursOf(b, mode)) - sumHours(hoursOf(a, mode)));

  const notes = useMemo(() => {
    const out: string[] = [];
    if (totals.QA > totals.Development && totals.QA > 0) out.push(`QA hours (${fmtHours(totals.QA)}h) exceed Development (${fmtHours(totals.Development)}h).`);
    people.forEach((w) => {
      const h = hoursOf(w, mode); const t = sumHours(h);
      const top = (['Research', 'QA', 'Maintenance'] as TaskCategory[]).sort((a, b) => h[b] - h[a])[0];
      if (t >= 6 && h[top] / t >= 0.5) out.push(`${w.name} has ${Math.round((h[top] / t) * 100)}% of their hours in ${top}.`);
    });
    if (!project && !category) projects.filter((p) => p.tasks > 0 && p.hours.Research === 0).slice(0, 3).forEach((p) => out.push(`${p.name} has no research work planned.`));
    return out.slice(0, 6);
  }, [people, totals, mode, projects, project, category]);

  if (!workload.length) return <div className="rounded-xl border border-slate-200/80 bg-white p-6 text-sm text-slate-500">No workload data yet.</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3">
        <span className="text-xs font-medium text-slate-500">Count</span>
        <button onClick={() => setMode('week')} className={btnChip(mode === 'week')}>Due this week</button>
        <button onClick={() => setMode('all')} className={btnChip(mode === 'all')}>All open tasks</button>
        <span className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />
        <select value={project} onChange={(e) => setProject(e.target.value)} className={selectCls} aria-label="Business or project"><option value="">All businesses</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select value={category} onChange={(e) => setCategory(e.target.value as TaskCategory | '')} className={selectCls} aria-label="Category"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        {(project || category) && <button onClick={() => { setProject(''); setCategory(''); }} className="text-xs text-slate-500 underline hover:text-slate-800">Clear</button>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="text-sm font-semibold text-slate-900">Team total</h2>
          <p className="mb-3 text-xs text-slate-500">{fmtHours(total)}h of estimated work, {mode === 'week' ? 'due this week' : 'across all open tasks'}.</p>
          {total === 0 ? <p className="text-sm text-slate-500">Nothing to show for this view.</p> : (
            <ul className="space-y-3">
              {CATEGORIES.filter((c) => totals[c] > 0).map((c) => (
                <li key={c}>
                  <div className="flex items-baseline justify-between text-sm"><span className="font-medium text-slate-800">{CATEGORY_STYLE[c].label}</span><span className="text-slate-600">{fmtHours(totals[c])}h <span className="text-slate-400">· {Math.round((totals[c] / total) * 100)}%</span></span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${CATEGORY_STYLE[c].bar}`} style={{ width: `${(totals[c] / total) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
          {reviewCount > 0 && (
            <button onClick={() => visitPm('dictionary')} className="mt-4 w-full rounded-lg bg-indigo-50 px-3 py-2 text-left text-xs text-indigo-800 hover:bg-indigo-100">
              <b>{reviewCount}</b> task{reviewCount === 1 ? '' : 's'} could not be sorted into a category. Review them in the Dictionary →
            </button>
          )}
        </section>

        <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="text-sm font-semibold text-slate-900">By person</h2>
          <p className="mb-3 text-xs text-slate-500">Each bar shows how that person's hours split across the four kinds of work.</p>
          {people.length === 0 ? <p className="text-sm text-slate-500">No one has estimated hours in this view.</p> : (
            <ul className="space-y-3">
              {people.map((w) => (
                <li key={w.name} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <span className="truncate text-sm font-medium text-slate-800">{w.name} <span className="font-normal text-slate-400">{fmtHours(sumHours(hoursOf(w, mode)))}h</span></span>
                  <CategoryBar hours={hoursOf(w, mode)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {notes.length > 0 && (
        <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="mb-1 text-sm font-semibold text-slate-900">Worth a look</h2>
          <ul className="list-disc space-y-0.5 pl-4 text-sm text-slate-600">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      <p className="text-xs text-slate-400">Categories come from the keyword rules in the Dictionary tab. They are a guide, not timesheets.</p>
    </div>
  );
}
