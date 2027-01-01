import { useEffect, useState } from 'react';
import PromptTab from './Operations/PromptTab';
import StrategicRoadmapWorkspace from './Operations/StrategicRoadmapWorkspace';
import PlanProposals from './Proposals/PlanProposals';

const tabs = [['roadmap', 'Goals & plans'], ['proposals', 'Proposals'], ['prompt', 'Prompt']] as const;

/**
 * Strategic roadmap and proposals for the boss and business owners, one at a time.
 * Delivery tasks, weekly capacity planning and QA remain in their existing workspaces.
 */
export default function BossOperationsWorkspace() {
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('roadmap');
  const [focusPlan, setFocusPlan] = useState<number | null>(null);

  // Submitting a plan on Goals & plans opens it in the proposal list.
  useEffect(() => {
    const submitted = (e: Event) => { setFocusPlan((e as CustomEvent<number>).detail); setTab('proposals'); };
    window.addEventListener('pm:plan-submitted', submitted);
    return () => window.removeEventListener('pm:plan-submitted', submitted);
  }, []);
  // Edits made in Proposals must be on screen when Goals & plans is opened again.
  const open = (key: (typeof tabs)[number][0]) => {
    if (key === 'roadmap' && tab !== 'roadmap') window.dispatchEvent(new Event('pm:operations-imported'));
    setTab(key);
  };

  return <div className="space-y-4">
    <div role="tablist" className="flex gap-1 border-b border-slate-200">
      {tabs.map(([key, name]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => open(key)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{name}</button>)}
    </div>
    {/* Both stay mounted so switching tabs does not lose an unsaved form. */}
    <div hidden={tab !== 'roadmap'}><StrategicRoadmapWorkspace /></div>
    <div hidden={tab !== 'proposals'}><PlanProposals active={tab === 'proposals'} focusPlan={focusPlan} /></div>
    <div hidden={tab !== 'prompt'}><PromptTab /></div>
  </div>;
}
