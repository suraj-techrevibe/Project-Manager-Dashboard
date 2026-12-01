import { useEffect, useRef } from 'react';
import axios from 'axios';

/**
 * "Send to…" from My Action List. The note is parked here, the target tab opens its own create form
 * prefilled from it, and only when the user saves that form is the note tagged as sent.
 */
export type Handoff = {
  target: string; noteId: number; title: string; text: string;
  business: string | null; project: string | null; priority: 'High' | 'Medium' | 'Low'; due: string | null; waiting: string | null;
};

const KEY = 'pm.handoff';
export const HANDOFF_EVENT = 'pm:handoff';

export function pushHandoff(h: Handoff) {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(h)); } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(HANDOFF_EVENT));
}

export function peekHandoff(targets: string[]): Handoff | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const h = raw ? JSON.parse(raw) as Handoff : null;
    return h && targets.includes(h.target) ? h : null;
  } catch { return null; }
}

export function takeHandoff(targets: string[]): Handoff | null {
  const h = peekHandoff(targets);
  if (h) { try { window.sessionStorage.removeItem(KEY); } catch { /* ignore */ } }
  return h;
}

/** Runs `onHandoff` once when a matching note arrives, whether this tab is already open or mounts afterwards. */
export function useHandoff(targets: string[], onHandoff: (h: Handoff) => void, consume = true) {
  const cb = useRef(onHandoff); cb.current = onHandoff;
  const key = targets.join(',');
  useEffect(() => {
    const list = key.split(',');
    const run = () => { const h = consume ? takeHandoff(list) : peekHandoff(list); if (h) cb.current(h); };
    run();
    window.addEventListener(HANDOFF_EVENT, run);
    return () => window.removeEventListener(HANDOFF_EVENT, run);
  }, [key, consume]);
}

/** Call after the target record has really been saved. */
export async function markHandoffSent(h: Handoff, ref?: string) {
  try {
    await axios.post(`/pm/api/action-items/${h.noteId}/send`, { target: h.target, ref: ref ?? h.title });
    window.dispatchEvent(new Event('pm:action-items-changed'));
  } catch { /* the record exists; only the tag on the note failed */ }
}
