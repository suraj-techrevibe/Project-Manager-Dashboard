import { useEffect, useRef, useState } from 'react';

/** A dropdown where you tick several options. Empty selection means "all". */
export default function MultiSelect({ label, allLabel, options, value, onChange, className = '' }: { label: string; allLabel: string; options: string[]; value: string[]; onChange: (v: string[]) => void; className?: string }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const text = value.length === 0 ? allLabel : value.length === 1 ? value[0] : `${label}: ${value.length} selected`;
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return <div ref={box} className="relative">
    <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}
      className={`${className} flex w-full items-center justify-between gap-2 text-left ${value.length ? '!border-indigo-400 !bg-indigo-50 font-medium !text-indigo-800' : ''}`}>
      <span className="truncate">{text}</span><span aria-hidden className="text-[10px] text-slate-400">▾</span></button>
    {open && <div role="listbox" aria-multiselectable="true" aria-label={label} className="absolute z-30 mt-1 max-h-64 min-w-full w-max max-w-xs overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
      {options.length === 0 && <p className="px-2 py-1.5 text-xs text-slate-500">No options</p>}
      {options.map((o) => <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} /><span className="truncate">{o}</span></label>)}
      {value.length > 0 && <button type="button" className="mt-1 w-full rounded px-2 py-1.5 text-left text-xs font-medium text-indigo-700 hover:bg-indigo-50" onClick={() => onChange([])}>Clear {label.toLowerCase()}</button>}
    </div>}
  </div>;
}
