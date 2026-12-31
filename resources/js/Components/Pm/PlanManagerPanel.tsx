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
  return <div className="flex flex-col gap-4">
    <div className="print:hidden"><div className="flex flex-wrap items-center justify-between gap-2"><div className="hidden sm:block">
      <p className="max-w-2xl text-xs text-slate-500">Pick a week, put project tasks into it, check the team can carry it, then send to Taskmandu. Staff and projects load from Taskmandu. Nothing is created there until you press Send.</p></div>
      <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto"><span role="status" className={`text-xs ${save === 'saved' ? 'text-slate-500' : save === 'saving' ? 'text-slate-500' : 'font-medium text-red-700'}`}>{saveText}</span>
        {api.sync !== 'idle' && <span role="status" className={`text-xs ${api.sync === 'error' ? 'font-medium text-red-700' : 'text-slate-500'}`}>{{ pending: 'Taskmandu sync in a few seconds…', syncing: 'Syncing to Taskmandu…', synced: 'Synced to Taskmandu', error: api.syncError ?? 'Taskmandu sync failed' }[api.sync]}</span>}
        {api.sync === 'error' && <button type="button" className={btnSecondary} onClick={() => void api.syncNow()}>Retry sync</button>}
        {(save === 'conflict' || save === 'error') && <button type="button" className={btnSecondary} onClick={() => void (save === 'conflict' ? api.reload() : api.retry())}>{save === 'conflict' ? 'Reload' : 'Retry'}</button>}
        <button type="button" className={btnSecondary} onClick={() => void api.reload()} disabled={save === 'saving'} title="Reload the workspace and Taskmandu status">Refresh{api.loadedAt ? ` · ${api.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</button></div></div>
      <div className="mt-2 flex items-center gap-1.5 sm:mt-3 sm:gap-2"><div className="flex min-w-0 gap-1.5 overflow-x-auto sm:gap-2" role="tablist">{TABS.map((t) => { const on = t.key === tabOf; return <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => go({ v: t.to })} className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold sm:px-4 sm:text-sm ${on ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{t.key === 'projects' ? <><span className="sm:hidden">Projects</span><span className="hidden sm:inline">{t.label}</span></> : t.label}{t.key === 'inbox' && inboxCount > 0 && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${on ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'}`}>{inboxCount}</span>}</button>; })}</div><GuideButton guide={tabGuide} title={tabGuide ? tabGuide.title : 'Plan manager'} /></div>
      {activeTab?.sub && <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label={`${activeTab.label} sections`}>{activeTab.sub.map(([v, l]) => { const on = view.v === v || (v === 'projects' && ['pedit', 'proposal'].includes(view.v)); return <button key={v} type="button" role="tab" aria-selected={on} onClick={() => go({ v })} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${on ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>; })}</div>}
    </div>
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
