import { useEffect, useRef, useState } from 'react';

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; phoneOnly?: boolean };

/** The "⋯" button: secondary actions that would otherwise crowd a header. */
export default function Menu({ label, items, leftOnPhone = false }: { label: string; items: MenuItem[]; leftOnPhone?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return <div ref={box} className="relative shrink-0">
    <button type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 sm:h-8 sm:w-8">⋯</button>
    {open && <div role="menu" className={`pm-drop absolute right-0 top-full z-30 mt-1 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg ${leftOnPhone ? 'max-sm:left-0 max-sm:right-auto' : ''}`}>
      {items.map(item => <button key={item.label} type="button" role="menuitem" disabled={item.disabled} onClick={() => { setOpen(false); item.onSelect(); }}
        className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50 ${item.danger ? 'text-rose-700' : 'text-slate-700'}`}>{item.label}</button>)}
    </div>}
  </div>;
}
