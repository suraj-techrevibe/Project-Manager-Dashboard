import { useEffect, useState } from 'react';
import axios from 'axios';

/**
 * "Send to…" from My Action List: the note travels to the destination tab, which opens its own create form
 * filled in. Nothing is created until you press that form's button; only then is the note tagged as sent.
 * The hand-over stays here (sessionStorage) until the form is saved or closed, so a tab that re-mounts
 * on open still finds it.
 */
export type PrefillTarget = 'request' | 'idea' | 'goal' | 'qa' | 'minutes' | 'brief' | 'weekly';

export type Prefill = {
  key: string;
  target: PrefillTarget;
  itemId: number;
  title: string;
  details: string;
  business: string;
  project: string;
  priority: 'High' | 'Medium' | 'Low';
  due: string;
  waitingFor: string;
};

const STORE = 'pm:prefill';
const EVENT = 'pm:prefill-changed';
let memory: Prefill | null = null;

function read(): Prefill | null {
  try { const raw = window.sessionStorage.getItem(STORE); return raw ? (JSON.parse(raw) as Prefill) : null; }
  catch { return memory; }
}

function write(value: Prefill | null) {
  memory = value;
  try { if (value) window.sessionStorage.setItem(STORE, JSON.stringify(value)); else window.sessionStorage.removeItem(STORE); }
  catch { /* storage blocked: the in-memory copy is enough */ }
  window.dispatchEvent(new Event(EVENT));
}

export function startPrefill(data: Omit<Prefill, 'key'>) {
  write({ ...data, key: `${data.itemId}-${data.target}-${Date.now()}` });
}

/** Form closed without saving. Only drops the hand-over if it is still this one. */
export function cancelPrefill(done: Prefill) {
  if (read()?.key === done.key) write(null);
}

/** The record was created by the destination form: tag the note as sent. */
export async function completePrefill(done: Prefill, ref: string) {
  cancelPrefill(done);
  try {
    await axios.post(`/pm/api/action-items/${done.itemId}/send`, { target: done.target, ref: ref.slice(0, 200) });
    window.dispatchEvent(new Event('pm:action-items-changed'));
  } catch { /* the record exists; only the note tag failed */ }
}

/** The pending hand-over for these targets, if any. */
export function usePrefill(targets: PrefillTarget[]): Prefill | null {
  const [value, setValue] = useState<Prefill | null>(read);
  useEffect(() => {
    const sync = () => setValue(read());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return value && targets.includes(value.target) ? value : null;
}

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Scroll the filled-in form into view once it has rendered. */
export function revealPrefill(id: string) {
  window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
}
