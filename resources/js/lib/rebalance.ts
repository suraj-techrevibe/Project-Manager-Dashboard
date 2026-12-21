import { labelOf, planHours, weeklyOf, state, num, type Ctx, type Plan, type Task } from './pmPlan';
import { scheduleCarryDueDates, type CarryDue } from './carryDueDates';

const RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const shift = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export type Move = { task_id: number; from: number; to: number | null; toStart: string; hours: number; who: string };
export type NewWeek = { start: string; end: string };
export type WeekLoad = { key: string; planId: number | null; start: string; end: string; name: string; load: Record<string, { stay: number; added: number; removed: number }> };
export type RebalanceResult = { moves: Move[]; newWeeks: NewWeek[]; weeks: WeekLoad[]; dues: Record<number, CarryDue>; kept: number };

/** Hours still to work on a task: planned hours minus what was logged. */
const remaining = (p: Plan, t: Task) => Math.max(0, planHours(p, t) - t.subs.reduce((a, u) => a + num(u.act === '' ? 0 : u.act), 0));

/**
 * Enforces each person's weekly hours (40 by default) from `fromPlanId` onward, Important before Regular.
 * Stays put: anything started (in progress, in review, blocked), done, and tasks without an owner. Their hours count against the cap.
 * Everything not started is placed in order (Important, due date, priority, id) while it fits; the first task that does not fit
 * and everything after it for that person goes to the next week, then the next, and so on. A task bigger than a whole week gets an empty week of its own.
 * Pure: it returns the moves and due dates, the caller applies them.
 */
export function rebalance(ctx: Ctx, fromPlanId: number): RebalanceResult | null {
  const first = ctx.doc.plans.find((p) => p.id === fromPlanId);
  if (!first) return null;
  const open = ctx.doc.plans.filter((p) => p.status !== 'closed' && p.start >= first.start).sort((a, b) => a.start.localeCompare(b.start));
  const inTwo = new Set<number>(); const seen = new Set<number>();
  ctx.doc.plans.filter((p) => p.status !== 'closed').forEach((p) => p.tids.forEach((id) => (seen.has(id) ? inTwo : seen).add(id)));
  const byId = new Map(ctx.doc.tasks.map((t) => [t.id, t]));
  const cap = (who: string) => { const s = ctx.people.find((x) => x.id === who); return s ? weeklyOf(s) : 40; };

  type Slot = { planId: number | null; start: string; end: string; name: string; plan?: Plan };
  const slots: Slot[] = open.map((p) => ({ planId: p.id, start: p.start, end: p.end, name: p.name, plan: p }));
  const owners = new Set<string>();
  open.forEach((p) => p.tids.forEach((id) => { const t = byId.get(id); if (t?.who) owners.add(t.who); }));

  const moves: Move[] = []; const weeks: WeekLoad[] = []; const newWeeks: NewWeek[] = [];
  const pool = new Map<string, { t: Task; h: number; from: number }[]>(); // overflow waiting for the next week, per person
  let kept = 0;

  for (let i = 0; i < slots.length || [...pool.values()].some((l) => l.length); i++) {
    if (i >= slots.length) { const last = slots[slots.length - 1]; const start = shift(last.start, 7); const w = { start, end: shift(start, 5) }; newWeeks.push(w); slots.push({ planId: null, start: w.start, end: w.end, name: `New week ${w.start}` }); }
    const slot = slots[i]; const load: WeekLoad['load'] = {};
    const ids = (slot.plan?.tids ?? []).filter((id) => !inTwo.has(id));
    owners.forEach((who) => {
      const mine: { t: Task; h: number; from: number; own: boolean }[] = [];
      ids.forEach((id) => { const t = byId.get(id); if (t && t.who === who) mine.push({ t, h: planHours(slot.plan!, t), from: slot.planId!, own: true }); });
      (pool.get(who) ?? []).forEach((x) => mine.push({ ...x, own: false }));
      const stays: typeof mine = []; const movable: typeof mine = [];
      mine.forEach((x) => { const k = state(ctx, x.t); if (k === 'cancelled' || k === 'archived') return; if (k === 'todo') movable.push(x); else stays.push({ ...x, h: x.own && k === 'progress' ? remaining(slot.plan!, x.t) : x.h }); });
      let used = stays.reduce((a, x) => a + x.h, 0);
      movable.sort((a, b) => Number(labelOf(a.t, ctx.doc.plans.find((p) => p.id === a.from)) === 'regular') - Number(labelOf(b.t, ctx.doc.plans.find((p) => p.id === b.from)) === 'regular')
        || (a.t.due || '9999').localeCompare(b.t.due || '9999') || (RANK[a.t.pri] ?? 2) - (RANK[b.t.pri] ?? 2) || a.t.id - b.t.id);
      const L = { stay: used, added: 0, removed: 0 }; const next: typeof movable = []; let full = false; let placed = 0; const limit = cap(who);
      movable.forEach((x) => {
        if (!full && (used + x.h <= limit + 1e-9 || (placed === 0 && used === 0))) {
          used += x.h; placed++; L.stay += x.h;
          if (!x.own || x.from !== slot.planId) { moves.push({ task_id: x.t.id, from: x.from, to: slot.planId, toStart: slot.start, hours: x.h, who }); L.added += x.h; L.stay -= x.h; } else kept++;
        } else { full = true; next.push(x); if (x.own) L.removed += x.h; }
      });
      pool.set(who, next.map((x) => ({ t: x.t, h: x.h, from: x.from })));
      // A task placed into a new week by a previous overflow and pushed on again is a single move, to its final week.
      if (L.stay || L.added || L.removed) load[who] = L;
    });
    weeks.push({ key: slot.planId != null ? String(slot.planId) : `new:${slot.start}`, planId: slot.planId, start: slot.start, end: slot.end, name: slot.name, load });
    if (i > 200) break;
  }
  // Collapse chains: a task pushed on again keeps only its last destination.
  const last = new Map<number, Move>(); moves.forEach((m) => last.set(m.task_id, m));
  const finalMoves = [...last.values()].filter((m) => m.to !== m.from);

  // New due dates inside each destination week for tasks whose date would fall before it.
  const dues: Record<number, CarryDue> = {};
  const byStart = new Map<string, Move[]>(); finalMoves.forEach((m) => byStart.set(m.toStart, [...(byStart.get(m.toStart) ?? []), m]));
  byStart.forEach((list, start) => {
    const slot = slots.find((x) => x.start === start)!;
    Object.assign(dues, scheduleCarryDueDates({
      carry: list.map((m) => ({ task_id: m.task_id, remaining_hours: m.hours })), tasks: ctx.doc.tasks, staff: ctx.people, planStart: start, planEnd: slot.end, leave: () => false,
    }));
  });
  return { moves: finalMoves, newWeeks, weeks: weeks.filter((w) => Object.keys(w.load).length), dues, kept };
}
