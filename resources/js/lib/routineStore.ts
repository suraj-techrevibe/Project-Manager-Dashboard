import axios from 'axios';
import { useEffect, useSyncExternalStore } from 'react';

/**
 * One shared copy of today's routine ticks for every view of the checklist (the tab and the bottom-bar sheet).
 * Each change goes to the server straight away and stays queued in the browser until the server confirms it,
 * so closing the sheet, reloading or losing the connection does not lose a tick.
 */
export type Ticks = Record<string, boolean>;
export interface DayRecord { day: string; exists: boolean; ticks: Ticks; skipped: boolean; missed: string[]; complete: boolean }
export interface RoutineState {
  /** The Sydney date these ticks belong to. */
  day: string;
  ticks: Ticks;
  skipped: boolean;
  history: DayRecord[];
  streak: number;
  loaded: boolean;
  save: 'saved' | 'saving' | 'retrying';
  error: string;
}
interface Change { changes: Ticks; required?: string[]; skipped?: boolean }
interface Queue { user: number | null; days: Record<string, Change> }

const QUEUE_KEY = 'pm-routine:queue';
let timezone = 'Australia/Sydney';

export const routineDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const readQueue = (): Queue => {
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (raw) return JSON.parse(raw) as Queue;
  } catch {
    /* storage blocked: the queue then lives in memory only */
  }
  return { user: null, days: {} };
};

let queue: Queue = typeof window === 'undefined' ? { user: null, days: {} } : readQueue();
const writeQueue = () => {
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* see readQueue */
  }
};

let state: RoutineState = {
  day: routineDay(), ticks: { ...queue.days[routineDay()]?.changes }, skipped: false,
  history: [], streak: 0, loaded: false, save: 'saved', error: '',
};
const listeners = new Set<() => void>();
const set = (patch: Partial<RoutineState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let sending = false;
/** Bumped on every tick and every confirmed save, so a slower load cannot overwrite something newer. */
let writes = 0;
let timer: number | undefined;
let backoff = 2000;

const schedule = (ms: number) => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), ms);
};

async function flush(): Promise<void> {
  if (sending) return;
  const day = Object.keys(queue.days).sort()[0];
  if (!day) {
    set({ save: 'saved' });
    return;
  }
  sending = true;
  set({ save: 'saving' });
  const sent: Change = JSON.parse(JSON.stringify(queue.days[day]));
  try {
    const { data } = await axios.put('/pm/api/routine', { day, ...sent });
    const waiting = queue.days[day];
    if (waiting) {
      // Keep anything that was changed again while this request was on its way.
      Object.entries(sent.changes).forEach(([id, v]) => {
        if (waiting.changes[id] === v) delete waiting.changes[id];
      });
      if (waiting.skipped === sent.skipped) delete waiting.skipped;
      if (!Object.keys(waiting.changes).length && waiting.skipped === undefined) delete queue.days[day];
    }
    writeQueue();
    writes++;
    backoff = 2000;
    sending = false;
    if (data.day?.day === state.day) set({ skipped: queue.days[state.day]?.skipped ?? data.day.skipped, error: '' });
    else set({ error: '' });
    void flush();
  } catch (e) {
    sending = false;
    const status = axios.isAxiosError(e) ? e.response?.status : undefined;
    if (status === 422) {
      // The server will never accept this one (for example, a day that is too old to edit).
      delete queue.days[day];
      writeQueue();
      set({ error: `Ticks for ${day} could not be saved.` });
      void flush();
      return;
    }
    set({
      save: 'retrying',
      error: status === 401 || status === 419
        ? 'Your sign-in expired. Reload the page: your ticks are kept and will then be saved.'
        : 'Not saved yet. Your ticks are kept in this browser and will be sent again.',
    });
    schedule(backoff);
    backoff = Math.min(backoff * 2, 60_000);
  }
}

export async function loadRoutine(): Promise<void> {
  const startedAt = writes;
  try {
    const { data } = await axios.get('/pm/api/routine');
    if (writes !== startedAt) return loadRoutine();
    timezone = data.timezone ?? timezone;
    if (queue.user !== null && data.user !== queue.user) queue = { user: data.user, days: {} };
    queue.user = data.user;
    writeQueue();
    const record = data.day as DayRecord;
    const waiting = queue.days[record.day];
    set({
      day: record.day,
      ticks: { ...record.ticks, ...waiting?.changes },
      skipped: waiting?.skipped ?? record.skipped,
      history: data.history ?? [],
      streak: data.streak ?? 0,
      loaded: true,
      error: '',
    });
    void flush();
  } catch {
    set({ loaded: true, error: 'Could not load your saved ticks. New ticks are kept in this browser and sent later.' });
  }
}

const queued = (day: string) => (queue.days[day] ??= { changes: {} });

/** Tick or untick items. `required` lists what must be ticked for today to count as complete. */
export function setTicks(changes: Ticks, required: string[]): void {
  writes++;
  const entry = queued(state.day);
  Object.assign(entry.changes, changes);
  entry.required = required;
  writeQueue();
  set({ ticks: { ...state.ticks, ...changes }, save: 'saving' });
  schedule(150);
}

export function setDayOff(skipped: boolean): void {
  writes++;
  queued(state.day).skipped = skipped;
  writeQueue();
  set({ skipped, save: 'saving' });
  schedule(0);
}

export async function catchUp(record: DayRecord): Promise<void> {
  try {
    await axios.post(`/pm/api/routine/${record.day}/catch-up`, { ticks: Object.fromEntries(record.missed.map((id) => [id, true])) });
    await loadRoutine();
  } catch {
    set({ error: 'Could not save the catch-up for that day.' });
  }
}

/** A tab left open overnight must not carry yesterday's ticks into today. */
function refresh(reload = false): void {
  const today = routineDay();
  if (today !== state.day) {
    set({ day: today, ticks: { ...queue.days[today]?.changes }, skipped: false, loaded: false });
    void loadRoutine();
  } else if (Object.keys(queue.days).length) {
    void flush();
  } else if (reload) {
    void loadRoutine();
  }
}

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  window.addEventListener('online', () => refresh(true));
  window.addEventListener('focus', () => refresh(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh(true);
  });
  window.setInterval(() => refresh(), 60_000);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useRoutine(): RoutineState {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    watch();
    void loadRoutine(); // also picks up ticks made on another device
  }, []);
  return snapshot;
}
