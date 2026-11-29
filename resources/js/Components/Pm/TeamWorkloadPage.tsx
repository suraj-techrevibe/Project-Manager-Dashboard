import { useState } from 'react';
import type { WorkloadRow } from '../../types/pm';
import InvestigationPanel from './investigation/InvestigationPanel';
import CapacityView from './team/CapacityView';
import MixView from './team/MixView';
import { btnChip } from './ui/kit';

type Tab = 'capacity' | 'mix' | 'investigations';
const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'capacity', label: 'Capacity', hint: 'Who can take more work?' },
  { key: 'mix', label: 'Type of work', hint: 'Development, research, QA or maintenance?' },
  { key: 'investigations', label: 'Investigations', hint: 'Which project is each developer reviewing?' },
];

/** Team workload, one question per tab. The Command center only shows a short summary and links here. */
export default function TeamWorkloadPage({ workload }: { workload: WorkloadRow[] }) {
  const [tab, setTab] = useState<Tab>('capacity');
  const current = TABS.find((t) => t.key === tab)!;
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Team workload">
          {TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={btnChip(tab === t.key)}>{t.label}</button>)}
        </div>
        <p className="mt-2 text-sm text-slate-600">{current.hint}</p>
      </div>
      {tab === 'capacity' && <CapacityView workload={workload} onOpenInvestigations={() => setTab('investigations')} />}
      {tab === 'mix' && <MixView workload={workload} />}
      {tab === 'investigations' && <InvestigationPanel />}
    </div>
  );
}
