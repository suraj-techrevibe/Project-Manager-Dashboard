import { useState } from 'react';
import StrategicRoadmapWorkspace from './Operations/StrategicRoadmapWorkspace';
import ProposalsWorkspace from './Proposals/ProposalsWorkspace';

const tabs = [['roadmap', 'Goals & plans'], ['proposals', 'Proposals']] as const;

/**
 * Strategic roadmap and proposals for the boss and business owners, one at a time.
 * Delivery tasks, weekly capacity planning and QA remain in their existing workspaces.
 */
export default function BossOperationsWorkspace() {
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('roadmap');
  return <div className="space-y-4">
    <div role="tablist" className="flex gap-1 border-b border-slate-200">
      {tabs.map(([key, name]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{name}</button>)}
    </div>
    {/* Both stay mounted so switching tabs does not lose an unsaved form. */}
    <div hidden={tab !== 'roadmap'}><StrategicRoadmapWorkspace /></div>
    <div hidden={tab !== 'proposals'}><ProposalsWorkspace /></div>
  </div>;
}
