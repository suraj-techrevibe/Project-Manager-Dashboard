import { useState } from 'react';
import AgendaBox from './AgendaBox';
import Changes, { Trend, allItems, diffCard } from './Changes';
import RiskList from './RiskList';
import { TeamSnapshot, TILE_LABEL, TileBar, itemsForTile, type TileKey } from './Snapshot';
import { JumpChip, LevelBadge, SummaryLine, workingOn, type JumpFn, type OpenFn, type TickFn, type TickMap } from './shared';
import type { CheckinPerson, CheckinSeen } from '@/types/pmCheckin';

export default function TeamView({ person, ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted, hideReview, seen, onSeen, onReset }: { person: CheckinPerson; ticks: TickMap; onTick: TickFn; onJump: JumpFn; onOpen: OpenFn; hideDiscussed: boolean; hideCompleted: boolean; hideReview: boolean; seen?: CheckinSeen; onSeen: (view: 'team' | 'project', name: string, s: CheckinSeen) => void; onReset: (keys: string[]) => void }) {
  const [tile, setTile] = useState<TileKey | null>(null);
  const d = diffCard(person, seen);
  const common = { ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted, hideReview, marks: d.marks, show: 'project' as const };
  return (
    <div className="space-y-4">
      <header className="pm-hero rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-slate-900">{person.name}</h2>
          <LevelBadge level={person.level} weight={person.weight} /> <Trend delta={d.delta} />
        </div>
        <p className="mt-1 text-sm text-slate-700"><SummaryLine summary={person.reasons} /></p>
        {person.involved.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Projects involved</span>
            {person.involved.map((p) => <JumpChip key={p.name} tone={p.risky ? 'danger' : 'neutral'} onClick={() => onJump('project', p.name)}>{p.name}{p.risky ? ` · ${p.risky} risky` : ''}</JumpChip>)}
          </div>
        )}
      </header>
      {person.snapshot.leave_days > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">On leave {person.snapshot.leave_days} day{person.snapshot.leave_days === 1 ? '' : 's'} this week, so capacity is {person.snapshot.capacity} h.</p>}
      <TeamSnapshot s={person.snapshot} pick={{ active: tile, onPick: setTile }} />
      {tile ? (() => {
        const rows = itemsForTile(tile, allItems(person));
        return <>
          <TileBar tile={tile} count={rows.length} onClear={() => setTile(null)} />
          <RiskList {...common} hideReview={tile === 'in_qa' ? false : common.hideReview} title={TILE_LABEL[tile]} items={rows} />
        </>;
      })() : <>
      <RiskList {...common} focus title="Riskiest first" hint="Highest risk score on top, oldest first." items={person.risky} />
      <Changes view="team" card={person} seen={seen} ticks={ticks} onSeen={onSeen} onReset={onReset} />
      <AgendaBox heading={`Talking agenda for ${person.name}`} items={person.risky} ticks={ticks} who="person" all={allItems(person)} />
      <RiskList {...common} title="Working on" hint="Status In Progress." items={workingOn(person)} />
      <RiskList {...common} title="In review / QA" hint="Waiting for review. Also in the QA Center; kept out of the risky list." items={person.qa} collapsed />
      <RiskList {...common} title="Waiting on them (not late yet)" items={person.waiting} />
      <RiskList {...common} title="Other open items" items={person.other} total={person.other_count} collapsed />
      </>}
      {person.risky.length + person.qa.length + person.in_progress.length + person.waiting.length + person.other_count === 0 && <p className="text-sm text-slate-500">No open items for {person.name}.</p>}
    </div>
  );
}
