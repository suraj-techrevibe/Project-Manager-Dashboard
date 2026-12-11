/** Labour-cost maths for the budget strips: per project (this week / this month / whole project) and per person. No React in here. */
import { cost, planCost, planHours, rate, shiftDay, state, type Ctx, type Plan, type Task } from './pmPlan';

export type Line = { pid: number; who: string; hours: number; cost: number };

/** Ongoing businesses get a budget per month; a client project has one fixed budget for the whole job. */
export const isClient = (pr: { kind?: string } | undefined) => pr?.kind === 'client';

/** The month a week belongs to (Sunday to Friday weeks that straddle two months count for the one holding Wednesday). */
export const weekMonth = (p: Plan) => shiftDay(p.start, 3).slice(0, 7);
export const monthName = (ym: string) => new Date(`${ym}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const counted = (ctx: Ctx, t: Task | undefined): t is Task => !!t && state(ctx, t) !== 'cancelled';

/** What one weekly plan commits: hours and cost for every task in it. */
export function weekLines(ctx: Ctx, p: Plan): Line[] {
  const byId = new Map(ctx.doc.tasks.map((t) => [t.id, t]));
  return p.tids.map((id) => byId.get(id)).filter((t): t is Task => counted(ctx, t)).map((t) => ({ pid: t.pid, who: t.who, hours: planHours(p, t), cost: planCost(ctx, p, t) }));
}
/** Everything planned in the weeks of one month, so a monthly budget starts again on the 1st instead of growing forever. */
export const monthLines = (ctx: Ctx, ym: string): Line[] => ctx.doc.plans.filter((p) => weekMonth(p) === ym).flatMap((p) => weekLines(ctx, p));

export const total = (lines: Line[], keep: (l: Line) => boolean = () => true) => lines.filter(keep).reduce((a, l) => ({ hours: a.hours + l.hours, cost: a.cost + l.cost }), { hours: 0, cost: 0 });

/** A client project's whole planned cost, from the full estimate of each of its tasks. */
export const projectTotal = (ctx: Ctx, pid: number) => ctx.doc.tasks.filter((t) => t.pid === pid && counted(ctx, t)).reduce((a, t) => ({ hours: a.hours + t.subs.reduce((n, u) => n + (Number(u.hrs) || 0), 0), cost: a.cost + cost(ctx, t) }), { hours: 0, cost: 0 });

/** People who have hours but no cost rate, so their cost shows as NPR 0. */
export const unrated = (ctx: Ctx, lines: Line[]) => [...new Set(lines.filter((l) => l.hours > 0).map((l) => ctx.people.find((s) => s.id === l.who)).filter((s) => s && !(rate(s) > 0)).map((s) => s!.name))];

export const budgetOf = (pr: { kind?: string; budget: number; monthly_budget?: number }) => (isClient(pr) ? pr.budget || 0 : pr.monthly_budget || 0);
export const pct = (used: number, budget: number) => (budget > 0 ? Math.round((used / budget) * 100) : 0);
export const tone = (p: number) => (p > 100 ? '#dc2626' : p > 80 ? '#f59e0b' : '#16a34a');
