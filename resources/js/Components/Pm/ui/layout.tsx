import { useState, type ReactNode } from 'react';
import Menu, { type MenuItem } from '../Operations/Menu';
import { Icon, btnSecondary } from './kit';

/** One page layout for every sidebar page: tabs, the main action with a ⋯ menu, then search and Filters. */
export type PageTab<K extends string> = { key: K; label: ReactNode; title?: string };

export function PageBar<K extends string = string>({ label, tabs, value, onChange, primary, menu, menuLabel = 'More actions' }: {
  label: string; tabs?: PageTab<K>[]; value?: K; onChange?: (k: K) => void; primary?: ReactNode; menu?: MenuItem[]; menuLabel?: string;
}) {
  // Many tabs do not fit beside the buttons on a phone, so the buttons get their own row there.
  const stack = (tabs?.length ?? 0) > 3;
  return (
    <div className={`flex items-end justify-between gap-2 border-b border-slate-200 ${stack ? 'flex-col-reverse sm:flex-row' : ''}`}>
      {tabs ? (
        <div role="tablist" aria-label={label} className={`-mb-px flex min-w-0 gap-1 overflow-x-auto ${stack ? 'w-full sm:w-auto' : ''} [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={value === t.key} title={t.title} onClick={() => onChange?.(t.key)}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium sm:px-4 ${value === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{t.label}</button>
          ))}
        </div>
      ) : <h2 className="py-2.5 text-sm font-semibold text-slate-800">{label}</h2>}
      <div className={`mb-1.5 flex shrink-0 items-center gap-2 ${stack ? 'self-end sm:self-auto' : ''}`}>
        {primary}
        {menu && menu.length > 0 && <Menu label={menuLabel} items={menu} />}
      </div>
    </div>
  );
}

export function FilterBar({ search, onSearch, placeholder = 'Search', active = 0, onClear, children, extra }: {
  search: string; onSearch: (v: string) => void; placeholder?: string;
  /** How many filters are set. Shown on the button so hidden filters are never a surprise. */
  active?: number; onClear?: () => void; children?: ReactNode; extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
        {children && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
            className={`${btnSecondary} ${open || active ? '!border-indigo-300 !bg-indigo-50 !text-indigo-800' : ''}`}>
            <Icon name="filter" className="h-4 w-4" /><span className="sr-only sm:not-sr-only">Filters</span>
            {active > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-xs font-bold text-white">{active}</span>}
          </button>
        )}
        {active > 0 && onClear && <button type="button" onClick={onClear} className="text-sm font-medium text-indigo-700 hover:underline">Clear</button>}
        {extra}
      </div>
      {/* Hidden, not unmounted, so dropdowns keep their own state. */}
      {children && <div hidden={!open} className="pm-drop rounded-xl border border-slate-200 bg-white p-3">{children}</div>}
    </div>
  );
}
