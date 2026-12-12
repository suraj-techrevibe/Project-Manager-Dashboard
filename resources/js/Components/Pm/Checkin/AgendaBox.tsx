import { useState } from 'react';
import { btnSecondary } from '../ui/kit';
import { SOURCE_LABEL, dueText, type TickMap } from './shared';
import type { CheckinItem } from '@/types/pmCheckin';

/** Builds a numbered talking agenda from the risky items not yet discussed, ready to copy. */
export default function AgendaBox({ heading, items, ticks, who, all }: { heading: string; items: CheckinItem[]; ticks: TickMap; who: 'person' | 'project'; all: CheckinItem[] }) {
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const make = () => {
    const open = items.filter((i) => !ticks[i.key]?.discussed_at);
    const lines = open.map((i, n) => {
      const bits = [i.reasons.map((r) => r.label).join(', '), dueText(i.due) && `due ${dueText(i.due)}`, who === 'person' ? i.project : i.person].filter(Boolean);
      return `${n + 1}. [${SOURCE_LABEL[i.source]}] ${i.title}${bits.length ? ` (${bits.join('; ')})` : ''}`;
    });
    setText(lines.length ? `${heading}\n${lines.join('\n')}` : `${heading}\nNothing risky left to discuss.`);
    setCopied(false);
  };

  /** After the meeting: what was discussed, fixed and agreed, ready to paste into a message or minutes. */
  const summary = () => {
    const done = all.filter((i) => ticks[i.key]?.discussed_at || ticks[i.key]?.fixed_at || ticks[i.key]?.note);
    const lines = done.map((i) => { const t = ticks[i.key]!; return `- ${i.title}${t.fixed_at ? ' (fixed)' : t.discussed_at ? ' (discussed)' : ''}${t.note ? `: ${t.note}` : ''}`; });
    setText(`${heading.replace('Talking agenda', 'Check-in summary')} (${new Date().toLocaleDateString()})\n${lines.length ? lines.join('\n') : 'Nothing ticked or noted yet.'}`);
    setCopied(false);
  };

  const copy = async () => {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch { /* the text stays selectable below */ }
    setCopied(true);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={make}>Make talking agenda</button>
        <button type="button" className={btnSecondary} onClick={summary}>Meeting summary</button>
        {text && <button type="button" className={btnSecondary} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>}
        <span className="text-xs text-slate-500">Numbered list of the risky items you have not discussed yet.</span>
      </div>
      {text && <textarea readOnly value={text} rows={Math.min(14, text.split('\n').length + 1)} className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-xs text-slate-800" onFocus={(e) => e.currentTarget.select()} />}
    </div>
  );
}
