import AgendaBox from './AgendaBox';
import RiskList from './RiskList';
import { TeamSnapshot } from './Snapshot';
import { JumpChip, LevelBadge, SummaryLine, type JumpFn, type OpenFn, type TickFn, type TickMap } from './shared';
import type { CheckinPerson } from '@/types/pmCheckin';

export default function TeamView({ person, ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted }: { person: CheckinPerson; ticks: TickMap; onTick: TickFn; onJump: JumpFn; onOpen: OpenFn; hideDiscussed: boolean; hideCompleted: boolean }) {
  const common = { ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted, show: 'project' as const };
  return (
    <div className="space-y-4">
      <header className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-slate-900">{person.name}</h2>
          <LevelBadge level={person.level} weight={person.weight} />
        </div>
        <p className="mt-1 text-sm text-slate-700"><SummaryLine summary={person.reasons} /></p>
        {person.involved.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Projects involved</span>
            {person.involved.map((p) => <JumpChip key={p.name} tone={p.risky ? 'danger' : 'neutral'} onClick={() => onJump('project', p.name)}>{p.name}{p.risky ? ` · ${p.risky} risky` : ''}</JumpChip>)}
          </div>
        )}
      </header>
      <TeamSnapshot s={person.snapshot} />
      <AgendaBox heading={`Talking agenda for ${person.name}`} items={person.risky} ticks={ticks} who="person" />
      <RiskList {...common} title="Riskiest first" hint="Highest risk score on top, oldest first." items={person.risky} />
      <RiskList {...common} title="Working on now" items={person.in_progress} />
      <RiskList {...common} title="Waiting on them (not late yet)" items={person.waiting} />
      <RiskList {...common} title="Other open items" items={person.other} total={person.other_count} collapsed />
      {person.risky.length + person.in_progress.length + person.waiting.length + person.other_count === 0 && <p className="text-sm text-slate-500">No open items for {person.name}.</p>}
    </div>
  );
}
