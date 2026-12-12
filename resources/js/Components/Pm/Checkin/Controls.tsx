import { useEffect, useState } from 'react';
import MultiSelect from '../ui/MultiSelect';
import { btnSecondary } from '../ui/kit';
import { EMPTY_FILTER, MORE_OPTIONS, SORT_LABEL, SOURCE_GROUPS, filtering, type CheckinFilter, type SortKey } from './shared';
import { REASON_LABELS } from './reasons';

export const HIDE_OPTIONS = ['Discussed', 'Completed', 'In review'];
type View = { name: string; filter: CheckinFilter; hide: string[] };
const KEY = 'pm.checkin.views';
const field = 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700';

const loadViews = (): View[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

/** Filter, Hide, sort and saved views. Every dropdown is a multi-select where it makes sense; none picked = everything. */
export default function Controls({ filter, setFilter, hide, setHide, statuses, projects }: {
  filter: CheckinFilter; setFilter: (f: CheckinFilter) => void; hide: string[]; setHide: (h: string[]) => void; statuses: string[]; projects: string[];
}) {
  const [views, setViews] = useState<View[]>([]);
  useEffect(() => setViews(loadViews()), []);
  const set = <K extends keyof CheckinFilter>(k: K, v: CheckinFilter[K]) => setFilter({ ...filter, [k]: v });
  const persist = (v: View[]) => { setViews(v); try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

  const save = () => {
    const name = window.prompt('Name this view (for example "Overdue tasks and action items")')?.trim();
    if (name) persist([...views.filter((v) => v.name !== name), { name, filter, hide }]);
  };
  const apply = (name: string) => { const v = views.find((x) => x.name === name); if (v) { setFilter({ ...EMPTY_FILTER, ...v.filter }); setHide(v.hide); } };
  const active = filtering(filter) || hide.length > 0;

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <MultiSelect label="Type" allLabel="Filter: all types" options={SOURCE_GROUPS.map((g) => g.label)} value={filter.sources} onChange={(v) => set('sources', v)} className={field} />
        <MultiSelect label="Reason" allLabel="Filter: any reason" options={REASON_LABELS} value={filter.reasons} onChange={(v) => set('reasons', v)} className={field} />
        <MultiSelect label="Status" allLabel="Filter: any status" options={statuses} value={filter.statuses} onChange={(v) => set('statuses', v)} className={field} />
        <MultiSelect label="Project" allLabel="Filter: any project" options={projects} value={filter.projects} onChange={(v) => set('projects', v)} className={field} />
        <MultiSelect label="More" allLabel="Filter: more…" options={MORE_OPTIONS} value={filter.more} onChange={(v) => set('more', v)} className={field} />
        <MultiSelect label="Hide" allLabel="Hide: nothing" options={HIDE_OPTIONS} value={hide} onChange={setHide} className={field} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={filter.q} onChange={(e) => set('q', e.target.value)} placeholder="Search title, project, person" className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm sm:w-64" aria-label="Search items" />
        <label className="flex items-center gap-1.5 text-sm text-slate-600">Sort
          <select value={filter.sort} onChange={(e) => set('sort', e.target.value as SortKey)} className={field}>
            {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
          </select>
        </label>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {views.length > 0 && (
            <select value="" onChange={(e) => e.target.value && apply(e.target.value)} className={field} aria-label="Saved views">
              <option value="">Saved views…</option>
              {views.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
            </select>
          )}
          <button type="button" className={btnSecondary} onClick={save} disabled={!active}>Save view</button>
          {views.length > 0 && <button type="button" className="text-xs text-slate-500 underline" onClick={() => { const n = window.prompt('Delete which saved view? Type its name.'); if (n) persist(views.filter((v) => v.name !== n.trim())); }}>Delete view</button>}
          {active && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => { setFilter(EMPTY_FILTER); setHide([]); }}>Clear all</button>}
        </span>
      </div>
    </div>
  );
}
