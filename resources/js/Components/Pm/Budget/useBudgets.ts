import { useCallback, useEffect, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import type { BudgetData } from '../../../lib/pmBudget';

export function useBudgets() {
  const [data, setData] = useState<BudgetData | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try { const res = await pmApi.budgets(); setData(res.data); setFailed(false); }
    catch { setFailed(true); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, setData, failed, reload };
}

export type Budgets = ReturnType<typeof useBudgets>;

export function budgetError(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  return (data?.errors ? Object.values(data.errors)[0]?.[0] : undefined) ?? data?.message ?? fallback;
}
