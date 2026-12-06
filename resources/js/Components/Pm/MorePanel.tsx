import { Icon } from './ui/kit';
import { PM_LOOK } from './PmShell';
import { PM_PAGES, visitPm, type PmPage } from '../../lib/pmNav';

const GROUPS: { title: string; keys: PmPage[] }[] = [
  { title: 'Create and organise work', keys: ['operations', 'brief', 'dictionary'] },
  { title: 'Checks and delivery', keys: ['scope', 'git', 'qa-reports'] },
  { title: 'Your routine', keys: ['checklist', 'action-list'] },
];

/** The pages that are not part of the daily loop. Nothing here was removed. */
export default function MorePanel() {
  return <div className="space-y-6">
    <p className="text-sm text-slate-600">Everything that is not part of your daily loop. The Daily Checklist and Action list are also in the bar at the bottom.</p>
    {GROUPS.map((g) => <section key={g.title}>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {g.keys.map((k) => { const p = PM_PAGES.find((x) => x.key === k)!; return <a key={k} href={p.href} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); visitPm(k, {}); }}
          className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Icon name={PM_LOOK[k].icon} className="h-[18px] w-[18px]" /></span>
          <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{p.label}</span><span className="mt-0.5 block text-xs text-slate-500">{PM_LOOK[k].blurb}</span></span>
        </a>; })}
      </div>
    </section>)}
  </div>;
}
