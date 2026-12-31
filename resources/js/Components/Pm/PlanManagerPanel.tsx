import { useEffect, useState } from 'react';
import { btnSecondary } from './ui/kit';
import { PlanEdit, PlansView } from './PlanManager/PlansView';
import { ProjectEdit, ProjectsView } from './PlanManager/ProjectsView';
import WeekView from './PlanManager/WeekView';
import BacklogView from './PlanManager/BacklogView';
import GuideView from './PlanManager/GuideView';
import PasteView from './PlanManager/PasteView';
import WeekPasteView from './PlanManager/WeekPasteView';
import CalendarView from './PlanManager/CalendarView';
import ViewBoundary from './PlanManager/ViewBoundary';
import { GuideButton } from './PageGuide';
import { PLAN_MANAGER_TAB_GUIDES } from './pageGuides';
import ProfitView from './PlanManager/ProfitView';
import ProposalView from './PlanManager/ProposalView';
import StaffView from './PlanManager/StaffView';
import UtilView from './PlanManager/UtilView';
import RequestsHome from './RequestsHome';
import { pmApi } from '../../lib/pmApi';
import { usePrefill } from '../../lib/pmPrefill';
import { Warn, type View } from './PlanManager/shared';
import { usePlanManager } from './PlanManager/usePlanManager';

type Tab = { key: string; label: string; to: View['v']; group: View['v'][]; sub?: [View['v'], string][] };
const TABS: Tab[] = [
  { key: 'week', label: 'Week', to: 'week', group: ['week', 'plans', 'edit'] },
  { key: 'projects', label: 'Projects & backlog', to: 'projects', group: ['projects', 'pedit', 'proposal', 'backlog', 'paste'], sub: [['projects', 'Projects and tasks'], ['backlog', 'Unscheduled'], ['paste', 'Paste plan']] },
  { key: 'inbox', label: 'Work inbox', to: 'requests', group: ['requests'] },
  { key: 'team', label: 'Team', to: 'calendar', group: ['calendar', 'staff', 'util', 'profit', 'guide'], sub: [['calendar', 'Leave calendar'], ['staff', 'Staff rates'], ['util', 'Utilization'], ['profit', 'Profit'], ['guide', 'Hours guide']] },
];

/** Plan manager: plan tasks and hours, see cost and profit, build proposals, then send tasks to Taskmandu. */
export default function PlanManagerPanel() {
  const api = usePlanManager(); const [view, setView] = useState<View>({ v: 'week' });
  const [inboxCount, setInboxCount] = useState(0);
  const { ctx, save, saveError, loading, loadError } = api;
  const incomingRequest = usePrefill(['request']);
  useEffect(() => { if (incomingRequest) setView({ v: 'requests' }); }, [incomingRequest?.key]);
  useEffect(() => {
    let active = true;
    pmApi.intakes('request').then(({ data }) => {
      if (active) setInboxCount(data.intakes.filter((item) => !['rejected', 'deferred', 'planned'].includes(item.status)).length);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [view.v]);
  const go = (v: View) => { setView(v); window.scrollTo({ top: 0 }); };
  const saveText = { saved: 'All changes saved', saving: 'Saving…', error: saveError ?? 'Could not save', conflict: saveError ?? 'Changed somewhere else' }[save];
  if (loading && !ctx) return <div className="rounded-xl border border-slate-200/80 bg-white p-6 text-sm text-slate-500">Loading Plan manager…</div>;
  if (!ctx) return <Warn tone="r">{loadError ?? 'Could not load the Plan manager.'} <button type="button" className="underline" onClick={() => void api.reload()}>Try again</button></Warn>;
  const props = { api, ctx, go };
  const tabOf = (view.v === 'paste' || view.v === 'weekpaste') && view.plan ? 'week' : TABS.find((t) => t.group.includes(view.v))?.key;
  const activeTab = TABS.find((t) => t.key === tabOf);
  const tabGuide = PLAN_MANAGER_TAB_GUIDES[view.v === 'week' ? 'plans' : view.v] ?? (view.v === 'proposal' ? PLAN_MANAGER_TAB_GUIDES.projects : undefined);
  return <div className="mx-auto w-full min-w-0 max-w-[1920px] space-y-5 px-1 sm:px-2 lg:px-4 2xl:px-6">
    <header className="print:hidden overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
      <div className="flex min-w-0 flex-col gap-3 border-b border-slate-100 bg-gradient-to-r from-white via-indigo-50/40 to-slate-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 lg:px-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Plan Manager</h1>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-slate-500">Plan weekly work, balance team capacity, manage projects and send approved tasks to Taskmandu.</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span role="status" className={`mr-auto text-xs ${save === 'saved' ? 'text-slate-500' : save === 'saving' ? 'text-slate-500' : 'font-medium text-red-700'}`}>{saveText}</span>
          {api.sync !== 'idle' && <span role="status" className={`max-w-full text-xs ${api.sync === 'error' ? 'font-medium text-red-700' : 'text-slate-500'}`}>{{ pending: 'Taskmandu sync pending…', syncing: 'Syncing…', synced: 'Synced to Taskmandu', error: api.syncError ?? 'Taskmandu sync failed' }[api.sync]}</span>}
          {api.sync === 'error' && <button type="button" className={btnSecondary} onClick={() => void api.syncNow()}>Retry sync</button>}
          {(save === 'conflict' || save === 'error') && <button type="button" className={btnSecondary} onClick={() => void (save === 'conflict' ? api.reload() : api.retry())}>{save === 'conflict' ? 'Reload' : 'Retry'}</button>}
          <button type="button" className={btnSecondary} onClick={() => void api.reload()} disabled={save === 'saving'} title="Reload the workspace and Taskmandu status">Refresh{api.loadedAt ? ` · ${api.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</button>
        </div>
      </div>
      <nav className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4 sm:p-4 lg:flex lg:items-center" role="tablist" aria-label="Plan Manager sections">
        {TABS.map((t) => { const on = t.key === tabOf; return <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => go({ v: t.to })} className={`flex min-w-0 items-center justify-center rounded-xl px-3 py-3 text-center text-sm font-semibold transition-colors sm:px-4 ${on ? 'bg-indigo-600 text-white shadow-sm' : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-200 hover:bg-indigo-50'}`}>{t.label}{t.key === 'inbox' && inboxCount > 0 && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${on ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'}`}>{inboxCount}</span>}</button>; })}
        <div className="col-span-2 flex justify-end sm:col-span-4 lg:col-span-1 lg:ml-auto"><GuideButton guide={tabGuide} title={tabGuide ? tabGuide.title : 'Plan manager'} /></div>
      </nav>
      {activeTab?.sub && <nav className="flex min-w-0 flex-wrap gap-2 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 sm:px-4" role="tablist" aria-label={`${activeTab.label} sections`}>{activeTab.sub.map(([v, l]) => { const on = view.v === v || (v === 'projects' && ['pedit', 'proposal'].includes(view.v)); return <button key={v} type="button" role="tab" aria-selected={on} onClick={() => go({ v })} className={`rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors ${on ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>; })}</nav>}
    </header>
    <ViewBoundary key={`${view.v}-${view.id ?? ''}-${view.plan ?? ''}`} onBack={() => go({ v: 'projects' })}>
    {view.v === 'week' && <WeekView key={view.id ?? 'now'} {...props} id={view.id} />}
    {view.v === 'plans' && <PlansView {...props} />}
    {view.v === 'edit' && <PlanEdit {...props} id={view.id!} />}
    {view.v === 'projects' && <ProjectsView {...props} />}
    {view.v === 'requests' && <RequestsHome />}
    {view.v === 'pedit' && <ProjectEdit {...props} id={view.id!} />}
    {view.v === 'proposal' && <ProposalView {...props} id={view.id!} />}
    {view.v === 'backlog' && <BacklogView {...props} />}
    {view.v === 'staff' && <StaffView {...props} />}
    {view.v === 'util' && <UtilView {...props} />}
    {view.v === 'profit' && <ProfitView {...props} />}
    {view.v === 'guide' && <GuideView {...props} />}
    {view.v === 'calendar' && <CalendarView {...props} />}
    {view.v === 'weekpaste' && view.plan !== undefined && <WeekPasteView key={view.plan} {...props} plan={view.plan} />}
    {view.v === 'paste' && <PasteView key={`${view.id ?? 'any'}-${view.plan ?? ''}`} {...props} id={view.id} forPlan={view.plan} />}
    </ViewBoundary>
  </div>;
}
