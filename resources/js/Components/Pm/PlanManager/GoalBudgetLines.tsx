import { useEffect, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import { goalMoney, goalTasks, hoursShort } from '../../../lib/goalBudget';
import type { Staff } from '../../../lib/pmPlan';
import type { PmOperationGoal, PmOperationPlan } from '../../../types/pm';

/** One line in the weekly planner for each active goal that has a budget. */
export default function GoalBudgetLines({ people }: { people: Staff[] }) {
  const [data, setData] = useState<{ goals: PmOperationGoal[]; plans: PmOperationPlan[] } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([pmApi.operationGoals(), pmApi.operationPlans()])
      .then(([g, p]) => live && setData({ goals: g.data.goals, plans: p.data.plans }))
      .catch(() => undefined); // extra information: the week board works without it
    return () => { live = false; };
  }, []);
  const lines = (data?.goals ?? []).filter((g) => g.budget && g.status === 'active')
    .map((g) => ({ g, m: goalMoney(g.budget!, goalTasks(g.id, data!.plans), people) }));
  if (!lines.length) return null;
  return <ul className="space-y-0.5 text-sm text-slate-700">{lines.map(({ g, m }) =>
    <li key={g.id}><span className="font-semibold">{g.title}:</span> <span className={m.hoursPlanned > m.hoursAvailable ? 'text-rose-700' : ''}>{hoursShort(m.hoursUsed)} of {hoursShort(m.hoursAvailable)} hours used</span></li>)}</ul>;
}
