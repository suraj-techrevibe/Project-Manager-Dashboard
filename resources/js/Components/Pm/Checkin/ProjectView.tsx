import { useState } from 'react';
import AgendaBox from './AgendaBox';
import Changes, { Trend, allItems, diffCard } from './Changes';
import RiskList from './RiskList';
import { ProjectSnapshot, TILE_LABEL, TileBar, itemsForTile, type TileKey } from './Snapshot';
import { JumpChip, LevelBadge, SummaryLine, workingOn, type JumpFn, type OpenFn, type TickFn, type TickMap } from './shared';
import type { CheckinProject, CheckinSeen } from '@/types/pmCheckin';

export default function ProjectView({ project, ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted, hideReview, seen, onSeen, onReset }: { project: CheckinProject; ticks: TickMap; onTick: TickFn; onJump: JumpFn; onOpen: OpenFn; hideDiscussed: boolean; hideCompleted: boolean; hideReview: boolean; seen?: CheckinSeen; onSeen: (view: 'team' | 'project', name: string, s: CheckinSeen) => void; onReset: (keys: string[]) => void }) {
  const [tile, setTile] = useState<TileKey | null>(null);
  const d = diffCard(project, seen);
  const common = { ticks, onTick, onJump, onOpen, hideDiscussed, hideCompleted, hideReview, marks: d.marks, show: 'person' as const };
  return (
    <div className="space-y-4">
      <header className="pm-hero rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-slate-900">{project.name}</h2>
          <LevelBadge level={project.level} weight={project.weight} /> <Trend delta={d.delta} />
        </div>
        <p className="mt-1 text-sm text-slate-700"><SummaryLine summary={project.reasons} /></p>
        {project.involved.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Talk to</span>
            {project.involved.map((p) => <JumpChip key={p.name} tone={p.risky ? 'danger' : 'neutral'} onClick={() => onJump('team', p.name)}>{p.name}{p.risky ? ` · ${p.risky} risky` : ''}</JumpChip>)}
          </div>
        )}
      </header>
      <ProjectSnapshot s={project.snapshot} pick={{ active: tile, onPick: setTile }} />
      {tile ? (() => {
        const rows = itemsForTile(tile, allItems(project));
        return <>
          <TileBar tile={tile} count={rows.length} onClear={() => setTile(null)} />
          <RiskList {...common} hideReview={tile === 'in_qa' ? false : common.hideReview} title={TILE_LABEL[tile]} items={rows} />
        </>;
      })() : <>
      <RiskList {...common} focus title="Riskiest first" hint="Highest risk score on top, oldest first." items={project.risky} />
      <Changes view="project" card={project} seen={seen} ticks={ticks} onSeen={onSeen} onReset={onReset} />
      <AgendaBox heading={`Talking agenda for ${project.name}`} items={project.risky} ticks={ticks} who="project" all={allItems(project)} />
      <RiskList {...common} title="Working on" hint="Status In Progress." items={workingOn(project)} />
      <RiskList {...common} title="In review / QA" hint="Waiting for review. Also in the QA Center; kept out of the risky list." items={project.qa} collapsed />
      <RiskList {...common} title="Waiting on them (not late yet)" items={project.waiting} />
      <RiskList {...common} title="Other open items" items={project.other} total={project.other_count} collapsed />
      </>}
      {project.risky.length + project.qa.length + project.in_progress.length + project.waiting.length + project.other_count === 0 && <p className="text-sm text-slate-500">No open items for {project.name}.</p>}
    </div>
  );
}
