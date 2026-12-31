import { useRef, type ReactNode } from 'react';
import { btnSecondary } from '../ui/kit';

export type Entry = { key: string; title: string; meta?: ReactNode; extra?: ReactNode };

/**
 * A list on the left and the picked entry on the right, the same way Goals & plans works.
 * Below the two-column breakpoint the list and the detail replace each other.
 * `value` is null until the person picks: a phone then shows the list, a wide screen the first entry.
 */
export default function MasterDetail({ heading, noun, entries, value, onChange, footer, detail }: {
  heading: string; noun: string; entries: Entry[]; value: string | null; onChange: (key: string | null) => void;
  footer?: ReactNode; detail: (key: string) => ReactNode;
}) {
  const top = useRef<HTMLDivElement>(null);
  const picked = entries.some((e) => e.key === value) ? value : null;
  const current = picked ?? entries[0]?.key;
  const show = (key: string | null) => {
    onChange(key);
    if (window.innerWidth < 1024) requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }));
  };

  return <div ref={top} className="scroll-mt-20 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
    <nav aria-label={heading} className={`rounded-xl border border-slate-200 bg-white ${picked !== null ? 'hidden lg:block' : ''}`}>
      <h3 className="border-b border-slate-100 px-3 py-2.5 text-sm font-semibold">{heading} ({entries.length})</h3>
      {entries.map((e) => <button key={e.key} type="button" aria-current={current === e.key} onClick={() => show(e.key)}
        className={`block w-full border-b border-slate-100 px-3 py-2.5 text-left last:border-0 ${current === e.key ? 'max-lg:hover:bg-slate-50 lg:bg-indigo-50' : 'hover:bg-slate-50'}`}>
        <span className="block break-words text-sm font-medium text-slate-900">{e.title}</span>
        {e.meta && <span className="block text-xs text-slate-500">{e.meta}</span>}
        {e.extra && <span className="block">{e.extra}</span>}
      </button>)}
      {!entries.length && <p className="px-3 py-3 text-sm text-slate-500">Nothing here yet.</p>}
      {footer && <div className="space-y-2 border-t border-slate-100 p-2">{footer}</div>}
    </nav>
    <div className={`min-w-0 space-y-3 ${picked === null ? 'hidden lg:block' : ''}`}>
      <button type="button" className={`${btnSecondary} lg:hidden`} onClick={() => show(null)}>← All {noun}</button>
      {current !== undefined && <div key={current}>{detail(current)}</div>}
    </div>
  </div>;
}
