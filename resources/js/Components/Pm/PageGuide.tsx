import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PmPage } from '@/lib/pmNav';
import { PAGE_GUIDES, type PageGuideContent } from './pageGuides';

/** A "?" button for the page header. Opens a short plain-language guide to the current page. */
export default function PageGuide({ page, title }: { page: PmPage; title: string }) {
  return <GuideButton guide={PAGE_GUIDES[page]} title={title} />;
}

/** The same "?" button for any guide content (used for each Plan Manager sub-tab). */
export function GuideButton({ guide, title }: { guide: PageGuideContent | undefined; title: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!guide) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`How to use ${title}`} title="How to use this page"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-300 text-sm font-semibold text-slate-500 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">?</button>
      {open && createPortal(
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-3" role="dialog" aria-modal="true" aria-label={`Guide: ${title}`} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">How to use this page</p>
                <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">✕</button>
            </div>
            <p className="mt-3 text-sm text-slate-800">{guide.purpose}</p>
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><span className="font-semibold text-slate-900">Open it when: </span><span className="text-slate-700">{guide.when}</span></div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">How to use it</h3>
            <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm text-slate-700">{guide.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">What to look for</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">{guide.lookFor.map((s) => <li key={s}>{s}</li>)}</ul>
            <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600"><span className="font-semibold text-slate-800">Then: </span>{guide.next}</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
