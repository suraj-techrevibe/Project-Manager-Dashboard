import { useEffect, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import { btnSecondary } from './ui/kit';
import { PlanEdit, PlanReport, PlansView } from './PlanManager/PlansView';
import { ProjectEdit, ProjectsView } from './PlanManager/ProjectsView';
import BacklogView from './PlanManager/BacklogView';
import GuideView from './PlanManager/GuideView';
import ProfitView from './PlanManager/ProfitView';
import ProposalView from './PlanManager/ProposalView';
import StaffView from './PlanManager/StaffView';
import UtilView from './PlanManager/UtilView';
import ClientWorkView from './PlanManager/ClientWorkView';
import { Warn, type View } from './PlanManager/shared';
import { usePlanManager } from './PlanManager/usePlanManager';

const TABS: [View['v'], string, View['v'][]][] = [
  ['plans', 'Weekly plans', ['plans', 'edit', 'report']], ['projects', 'Projects', ['projects', 'pedit', 'proposal']], ['client-work', 'Client work', ['client-work']], ['backlog', 'Backlog', ['backlog']],
  ['staff', 'Staff rates', ['staff']], ['util', 'Utilization', ['util']], ['profit', 'Profit', ['profit']], ['guide', 'Hours guide', ['guide']],
];

/** Plan manager: plan tasks and hours, see cost and profit, build proposals, then send tasks to Taskmandu. */
export default function PlanManagerPanel() {
  const api = usePlanManager(); const [view, setView] = useState<View>({ v: 'plans' });
  const { ctx, save, saveError, loading, loadError } = api;
  // Client work disappears from the tabs only once every old request has a copy in Requests & Ideas.
  const [copied, setCopied] = useState<string[] | null>(null);
  useEffect(() => { pmApi.intakes('request').then((r) => setCopied(r.data.intakes.map((i) => i.legacy_key ?? '').filter(Boolean))).catch(() => setCopied(null)); }, [api.loadedAt]);
  const oldRequests = ctx?.doc.requests ?? [];
  const hideClientWork = copied !== null && oldRequests.every((r) => copied.includes(`client:${r.id}`)) && view.v !== 'client-work';
  const go = (v: View) => { setView(v); window.scrollTo({ top: 0 }); };
  const saveText = { saved: 'All changes saved', saving: 'Saving…', error: saveError ?? 'Could not save', conflict: saveError ?? 'Changed somewhere else' }[save];
  if (loading && !ctx) return <div className="rounded-xl border border-slate-200/80 bg-white p-6 text-sm text-slate-500">Loading Plan manager…</div>;
  if (!ctx) return <Warn tone="r">{loadError ?? 'Could not load the Plan manager.'} <button type="button" className="underline" onClick={() => void api.reload()}>Try again</button></Warn>;
  const props = { api, ctx, go };
  return <div className="flex flex-col gap-4">
    <div className="print:hidden"><div className="flex flex-wrap items-center justify-between gap-2"><div>
      <p className="max-w-2xl text-xs text-slate-500">Plan tasks, hours and cost, build proposals, then send tasks to Taskmandu. Staff and projects load from Taskmandu. Nothing is created there until you press Send.</p></div>
      <div className="flex items-center gap-2"><span role="status" className={`text-xs ${save === 'saved' ? 'text-slate-500' : save === 'saving' ? 'text-slate-500' : 'font-medium text-red-700'}`}>{saveText}</span>
        {(save === 'conflict' || save === 'error') && <button type="button" className={btnSecondary} onClick={() => void (save === 'conflict' ? api.reload() : api.retry())}>{save === 'conflict' ? 'Reload' : 'Retry'}</button>}
        <button type="button" className={btnSecondary} onClick={() => void api.reload()} disabled={save === 'saving'} title="Reload the workspace and Taskmandu status">Refresh{api.loadedAt ? ` · ${api.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</button></div></div>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist">{TABS.filter(([v]) => !(v === 'client-work' && hideClientWork)).map(([v, label, group]) => <button key={v} type="button" role="tab" aria-selected={group.includes(view.v)} onClick={() => go({ v })} className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${group.includes(view.v) ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</button>)}</div></div>
    {view.v === 'plans' && <PlansView {...props} />}
    {view.v === 'edit' && <PlanEdit {...props} id={view.id!} />}
    {view.v === 'report' && <PlanReport {...props} id={view.id!} />}
    {view.v === 'projects' && <ProjectsView {...props} />}
    {view.v === 'client-work' && <ClientWorkView {...props} />}
    {view.v === 'pedit' && <ProjectEdit {...props} id={view.id!} />}
    {view.v === 'proposal' && <ProposalView {...props} id={view.id!} />}
    {view.v === 'backlog' && <BacklogView {...props} />}
    {view.v === 'staff' && <StaffView {...props} />}
    {view.v === 'util' && <UtilView {...props} />}
    {view.v === 'profit' && <ProfitView {...props} />}
    {view.v === 'guide' && <GuideView {...props} />}
  </div>;
}
