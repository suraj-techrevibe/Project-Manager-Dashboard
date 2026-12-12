import { useState } from 'react';
import { pmApi } from '@/lib/pmApi';
import { btnSecondary } from '../ui/kit';
import { ago, type TickMap } from './shared';
import type { CheckinItem, CheckinPerson, CheckinProject, CheckinSeen } from '@/types/pmCheckin';

type Card = CheckinPerson | CheckinProject;
export const liveItems = (c: Card): CheckinItem[] => [...c.risky, ...c.qa, ...c.in_progress, ...c.waiting];
export const allItems = (c: Card): CheckinItem[] => [...liveItems(c), ...c.other];

const snapshotOf = (c: Card): CheckinSeen['items'] => Object.fromEntries(liveItems(c).map((i) => [i.key, { r: i.reasons.map((r) => r.code), s: i.detail ?? '' }]));

/** What changed on this card since the last "Mark as checked". Pure, so RiskList can mark rows with it too. */
export function diffCard(c: Card, seen?: CheckinSeen) {
  const marks: Record<string, 'New' | 'Worse'> = {};
  let resolved = 0;
  if (seen) {
    const now = new Set(liveItems(c).map((i) => i.key));
    liveItems(c).forEach((i) => {
      const was = seen.items[i.key];
      if (!was) marks[i.key] = 'New';
      else if (i.reasons.some((r) => !was.r.includes(r.code))) marks[i.key] = 'Worse';
    });
    resolved = Object.keys(seen.items).filter((k) => !now.has(k)).length;
  }
  return { marks, resolved, delta: seen ? Math.round((c.weight - seen.weight) * 10) / 10 : null };
}

export function Trend({ delta }: { delta: number | null }) {
  if (delta === null || delta === 0) return null;
  return <span className={`text-xs font-semibold ${delta > 0 ? 'text-red-600' : 'text-emerald-600'}`} title="Risk score change since your last check-in">{delta > 0 ? '▲' : '▼'} {Math.abs(delta)}</span>;
}

/** "Since last check-in", "From last time" notes, and the Mark as checked / New check-in buttons. */
export default function Changes({ view, card, seen, ticks, onSeen, onReset }: {
  view: 'team' | 'project'; card: Card; seen?: CheckinSeen; ticks: TickMap; onSeen: (view: 'team' | 'project', name: string, s: CheckinSeen) => void; onReset: (keys: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const d = diffCard(card, seen);
  const newN = Object.values(d.marks).filter((m) => m === 'New').length;
  const worseN = Object.values(d.marks).filter((m) => m === 'Worse').length;
  const notes = allItems(card).filter((i) => ticks[i.key]?.note);
  const keys = allItems(card).map((i) => i.key).filter((k) => ticks[k]?.discussed_at);

  const mark = async () => {
    setBusy(true);
    try {
      const { data } = await pmApi.checkinSeen({ view, name: card.name, weight: card.weight, items: snapshotOf(card) });
      onSeen(view, card.name, data.seen);
    } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try { await pmApi.checkinReset(keys); onReset(keys); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-slate-700">
          {seen
            ? <>Since your last check-in ({ago(seen.at) ?? 'earlier'}): <b>{newN}</b> new, <b>{worseN}</b> worse, <b>{d.resolved}</b> resolved or moved on. <Trend delta={d.delta} /></>
            : 'First check-in for this card. Press "Mark as checked" after the meeting and next time you will see what changed.'}
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={btnSecondary} disabled={busy} onClick={() => void mark()}>Mark as checked</button>
          <button className={btnSecondary} disabled={busy || keys.length === 0} onClick={() => void reset()} title="Clears the Discussed ticks. Fixed ticks and agreed notes stay.">New check-in ({keys.length})</button>
        </span>
      </div>
      {notes.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Agreed last time</p>
          <ul className="mt-1 space-y-1 text-xs text-amber-950">
            {notes.map((i) => <li key={i.key}><b>{i.title}</b>: {ticks[i.key]!.note} <span className="text-amber-700">({ago(ticks[i.key]!.note_at ?? null) ?? 'earlier'})</span></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
