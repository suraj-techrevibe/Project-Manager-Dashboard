import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pmApi } from './pmApi';
import { hr, weeklyOf, type Ctx } from './pmPlan';

/** One open task counted against a person. */
export type CapItem = { source: 'plan' | 'taskmandu' | 'request'; id: string; card_id?: number; title: string; project_id: string | number | null; project_name?: string | null; hours: number; assumed: boolean; due: string | null; priority: string | null; status: string | null; url: string | null };
/** What the server says about one person for a window. This is the only capacity maths in the app. */
export type PersonCap = {
  id: string; name: string; weekly_hours: number; utilization: number;
  paid_hours: number; leave_hours: number; target_hours: number; overhead_hours: number; overhead_allowance: number;
  plan_hours: number; taskmandu_hours: number; assumed_hours: number; assumed_count: number;
  used_hours: number; free_hours: number; status: 'ok' | 'over_target' | 'over_paid'; items: CapItem[];
};
export type Capacity = { from: string; to: string; days: number; default_task_hours: number; people: Record<string, PersonCap> };

export const capacityBody = (ctx: Ctx, from: string, to: string) => ({
  from, to,
  people: ctx.people.map((s) => ({ id: s.id, name: s.name, weekly: weeklyOf(s), util: s.util || 100 })),
  doc: { staff: ctx.doc.staff, plans: ctx.doc.plans, tasks: ctx.doc.tasks },
});

export const fetchCapacity = async (ctx: Ctx, from: string, to: string): Promise<Capacity> => (await pmApi.capacity(capacityBody(ctx, from, to))).data;

/** Capacity for a window, recalculated shortly after the working copy changes (so what-if edits show before saving). */
export function useCapacity(ctx: Ctx | null, from?: string, to?: string) {
  const [cap, setCap] = useState<Capacity | null>(null); const [error, setError] = useState<string | null>(null); const seq = useRef(0);
  const body = useMemo(() => (ctx && from && to ? JSON.stringify(capacityBody(ctx, from, to)) : null), [ctx?.doc, ctx?.people, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = useCallback(() => {
    if (!body) return; const n = ++seq.current;
    pmApi.capacity(JSON.parse(body)).then(({ data }) => { if (n === seq.current) { setCap(data); setError(null); } }).catch(() => { if (n === seq.current) setError('Could not calculate capacity.'); });
  }, [body]);
  useEffect(() => { const t = setTimeout(run, 350); return () => clearTimeout(t); }, [run]);
  return { cap, error, reload: run };
}

export const freeText = (p: PersonCap) => (p.free_hours < 0 ? `${hr(-p.free_hours)} over` : hr(p.free_hours));
export const capLabel = (p: PersonCap): [string, 'r' | 'w' | ''] => p.status === 'over_paid' ? ['Over paid hours', 'r'] : p.status === 'over_target' ? ['Over target', 'w'] : ['OK', ''];

/** Warnings for the people who have work in a plan or are over target, from the server numbers. */
export function capacityWarnings(cap: Capacity | null, ids: string[]): ['w' | 'r', string][] {
  if (!cap) return [];
  const out: ['w' | 'r', string][] = [];
  Object.values(cap.people).filter((p) => ids.includes(p.id) || p.plan_hours > 0).forEach((p) => {
    const [l, k] = capLabel(p);
    if (k) out.push([k, `${p.name}: ${hr(p.plan_hours)} planned${p.taskmandu_hours ? ` + ${hr(p.taskmandu_hours)} already in Taskmandu` : ''}, ${l.toLowerCase()} (target ${hr(p.target_hours)}, paid ${hr(p.paid_hours)})`]);
    if (p.assumed_count) out.push(['w', `${p.name}: ${p.assumed_count} open Taskmandu task(s) have no hour estimate; ${hr(p.assumed_hours)} is assumed (${hr(cap.default_task_hours)} each)`]);
    if (p.overhead_hours > p.overhead_allowance) out.push(['w', `${p.name}: operational reservations ${hr(p.overhead_hours)} exceed the ${hr(p.overhead_allowance)} hour allowance for meetings, QA and coordination`]);
  });
  return out;
}

/** Capacity for several windows at once (one request per distinct window). Keyed `from|to`. */
export function useCapacityMap(ctx: Ctx | null, windows: { from: string; to: string }[]) {
  const [map, setMap] = useState<Record<string, Capacity>>({});
  const keys = [...new Set(windows.map((w) => `${w.from}|${w.to}`))].sort().join(',');
  const body = useMemo(() => (ctx ? JSON.stringify({ doc: { staff: ctx.doc.staff, plans: ctx.doc.plans, tasks: ctx.doc.tasks }, people: ctx.people.map((s) => ({ id: s.id, name: s.name, weekly: weeklyOf(s), util: s.util || 100 })) }) : null), [ctx?.doc, ctx?.people]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!body || !keys) return; let live = true; const base = JSON.parse(body);
    const t = setTimeout(() => { keys.split(',').forEach((k) => { const [from, to] = k.split('|'); pmApi.capacity({ ...base, from, to }).then(({ data }) => { if (live) setMap((m) => ({ ...m, [k]: data })); }).catch(() => undefined); }); }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [body, keys]);
  return map;
}
