import { useState } from 'react';

const box = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900';
const btn = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50';

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/**
 * "Paste & fill" panel for one form. The template is already in the box so it can be copied to an AI,
 * edited by hand, or replaced with the AI's filled answer. Fill only touches fields that have a value.
 */
export default function PasteFill({ template, onFill, hint }: { template: string; onFill: (text: string) => { filled: string[]; warnings: string[] }; hint?: string }) {
  const [text, setText] = useState(template);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fill = () => {
    if (!text.trim() || text.trim() === template.trim()) { setMsg({ ok: false, text: 'Replace the template text with your filled version first.' }); return; }
    const r = onFill(text);
    setMsg(r.filled.length
      ? { ok: true, text: `Filled ${r.filled.length} field${r.filled.length === 1 ? '' : 's'}. Check them below.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''}` }
      : { ok: false, text: `No fields found. Keep the labels (for example "Title:") from the template.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''}` });
  };

  return <details className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
    <summary className="cursor-pointer text-sm font-semibold text-indigo-800">Paste &amp; fill this form from the template</summary>
    <p className="mt-2 text-xs text-slate-600">{hint || 'Copy the template, fill it in (or have an AI fill it), paste it back here and click Fill. You can edit every field afterwards.'}</p>
    <textarea aria-label="Template text" className={box + ' mt-2'} rows={8} value={text} onChange={e => { setText(e.target.value); setMsg(null); }} spellCheck={false}/>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={btn} onClick={fill}>Fill form</button>
      <button type="button" className={btn} onClick={async () => setMsg({ ok: await copyText(template), text: 'Template copied.' })}>Copy template</button>
      <button type="button" className={btn} onClick={() => { setText(template); setMsg(null); }}>Reset to template</button>
    </div>
    {msg && <p role="status" className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
  </details>;
}
