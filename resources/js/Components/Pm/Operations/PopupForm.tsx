import { type ReactNode } from 'react';
import Modal from '@/Components/Modal';

/** A form in a popup: scrolling body, buttons always visible, asks before throwing away typed changes. */
export default function PopupForm({ title, dirty, saving, saveLabel = 'Save', error, extra, onSave, onClose, children }: {
  title: string; dirty: boolean; saving: boolean; saveLabel?: string; error?: string; extra?: ReactNode;
  onSave: () => void; onClose: () => void; children: ReactNode;
}) {
  const close = () => { if (!saving && (!dirty || window.confirm('Discard your changes?'))) onClose(); };
  return <Modal show maxWidth="xl" onClose={close}>
    <form className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[85dvh]" onSubmit={e => { e.preventDefault(); if (!saving) onSave(); }}>
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-5">
        <h3 className="min-w-0 truncate font-semibold text-slate-900">{title}</h3>
        <button type="button" aria-label="Close" className="px-2 text-xl leading-none text-slate-400 hover:text-slate-700" onClick={close}>×</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">{children}</div>
      {error && <p role="alert" className="bg-rose-50 px-5 py-2 text-sm text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-2.5 sm:px-5">
        {extra && <div className="mr-auto flex flex-wrap gap-2">{extra}</div>}
        <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={close}>Cancel</button>
        <button type="submit" disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? 'Saving…' : saveLabel}</button>
      </div>
    </form>
  </Modal>;
}
