<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Models\PmIntake;
use App\Models\PmPlanWorkspace;
use Carbon\CarbonImmutable;

/**
 * "Fit into plan" check for a request. Free hours come from CapacityService only.
 * Allocations are a list of {week (Sunday date), person_id, name, hours}.
 */
class IntakeFitService
{
    /** A task that has hours but no person yet (saved as a draft). It can never be approved. */
    public const UNASSIGNED = 'unassigned';

    public function __construct(private CapacityService $capacity) {}

    /** Turn any date into the Sunday that starts its working week. */
    public function weekStart(string $date): string
    {
        return $this->capacity->week($date)[0];
    }

    /**
     * @param  array<int, array{week: string, person_id: string, name?: string, hours: float|int}>  $allocations
     */
    public function check(?float $estimate, array $allocations, ?int $excludeIntakeId = null, array $moves = []): array
    {
        $doc = PmPlanWorkspace::current()->data ?? [];
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $margin = min(90.0, max(0.0, (float) ($doc['margin'] ?? 0)));

        $rows = [];
        $unassigned = 0;
        foreach ($allocations as $a) {
            $hours = max(0.0, (float) ($a['hours'] ?? 0));
            $pid = trim((string) ($a['person_id'] ?? ''));
            if ($hours > 0 && $pid === self::UNASSIGNED) {
                $unassigned++;

                continue;
            }
            if ($hours <= 0 || $pid === '' || empty($a['week'])) {
                continue;
            }
            $week = $this->weekStart((string) $a['week']);
            $rows[$week][$pid] = [
                'person_id' => $pid,
                'name' => trim((string) ($a['name'] ?? '')) ?: (string) ($staff[$pid]['name'] ?? $pid),
                'hours' => ($rows[$week][$pid]['hours'] ?? 0) + $hours,
            ];
        }
        // Weeks that only have staged moves still need checking (the receiving person must have room).
        foreach ($moves as $m) {
            if (! empty($m['week'])) {
                $rows[$this->weekStart((string) $m['week'])] ??= [];
            }
        }
        ksort($rows);

        $errors = [];
        $warnings = [];
        $weeks = [];
        $total = 0.0;
        $labour = 0.0;
        foreach ($rows as $week => $people) {
            $to = CarbonImmutable::parse($week)->addDays(5)->toDateString();
            $cap = $this->capacity->forWindow($week, $to, array_map(fn ($p) => ['id' => $p['person_id'], 'name' => $p['name']], array_values($people)), $doc, $excludeIntakeId, $moves);
            $list = [];
            foreach ($people as $pid => $p) {
                $c = $cap['people'][$pid] ?? null;
                $free = $c['free_hours'] ?? 0.0;
                $paidFree = ($c['paid_hours'] ?? 0.0) - ($c['used_hours'] ?? 0.0);
                $over = max(0.0, $p['hours'] - max(0.0, $free));
                $s = $staff[$pid] ?? null;
                $monthly = (float) ($s['monthly'] ?? 0);
                $weekly = (float) (($s['weekly'] ?? 0) ?: config('pm.weekly_capacity_hours', 40));
                $rate = $monthly > 0 ? $monthly / ($weekly * 52 / 12) : 0.0;
                if ($over > 0.001) {
                    $warnings[] = "{$p['name']} has {$this->n(max(0.0, $free))} h free in the week of {$week}; this request needs {$this->n($p['hours'])} h.";
                }
                if ($rate <= 0) {
                    $warnings[] = "{$p['name']} has no cost rate, so their hours add nothing to the labour cost. Set a monthly cost in Plan Manager > Staff.";
                }
                $total += $p['hours'];
                $labour += $p['hours'] * $rate;
                $list[] = [
                    'person_id' => $pid, 'name' => $p['name'], 'requested' => round($p['hours'], 2),
                    'used' => $c['used_hours'] ?? 0, 'target' => $c['target_hours'] ?? 0, 'paid' => $c['paid_hours'] ?? 0,
                    'free' => round($free, 2), 'paid_free' => round($paidFree, 2), 'over_by' => round($over, 2),
                    'assumed_count' => $c['assumed_count'] ?? 0, 'rate' => round($rate, 2),
                ];
            }
            foreach ($moves as $m) {
                if ($this->weekStart((string) ($m['week'] ?? '')) !== $week) {
                    continue;
                }
                if (($m['action'] ?? '') === 'move') {
                    $r = $cap['people'][$m['to_id'] ?? ''] ?? null;
                    if ($r && $r['free_hours'] < -0.001) {
                        $warnings[] = "{$r['name']} would be over their free hours after taking \"{$m['title']}\" in the week of {$week}.";
                    }
                } elseif (($m['action'] ?? '') === 'defer' && ($m['source'] ?? '') === 'plan' && ! $this->planFor($doc, CarbonImmutable::parse($week)->addDays(7)->toDateString())) {
                    $errors[] = "\"{$m['title']}\" cannot be deferred: there is no open weekly plan for next week to move it into.";
                }
            }
            $weeks[] = ['from' => $week, 'to' => $to, 'people' => $list];
        }

        if ($unassigned > 0) {
            $errors[] = $unassigned === 1 ? 'One task is not assigned to anyone yet.' : "{$unassigned} tasks are not assigned to anyone yet.";
        }
        if (! $estimate || $estimate <= 0) {
            $errors[] = 'Enter a whole-request estimate in hours.';
        }
        if ($total <= 0) {
            $errors[] = 'Enter hours for at least one person and week.';
        }
        if ($estimate && $total > $estimate + 0.001) {
            $errors[] = "Allocated {$this->n($total)} h is more than the whole-request estimate of {$this->n($estimate)} h.";
        }

        // Labour cost of the whole request: spread the estimate in proportion to the planned hours.
        $wholeLabour = ($estimate && $total > 0) ? $labour / $total * $estimate : 0.0;

        return [
            'ok' => $errors === [],
            'errors' => array_values(array_unique($errors)),
            'warnings' => array_values(array_unique($warnings)),
            'estimate_hours' => $estimate ?: 0,
            'allocated_hours' => round($total, 2),
            'weeks' => $weeks,
            'labour_cost' => round($wholeLabour, 2),
            'margin' => $margin,
            'suggested_quote' => round($wholeLabour / (1 - $margin / 100), 2),
        ];
    }

    public function checkIntake(PmIntake $intake, ?float $estimate = null, ?array $allocations = null, ?array $moves = null): array
    {
        return $this->check($estimate ?? ($intake->estimate_hours ?: null), $allocations ?? ($intake->allocations ?? []), $intake->id, $moves ?? ($intake->staged_moves ?? []));
    }


    /** Free hours per staff member for one week, with staged moves applied. */
    public function freeHours(string $week, ?int $intakeId, array $moves): array
    {
        $doc = PmPlanWorkspace::current()->data ?? [];
        $week = $this->weekStart($week);
        $cap = $this->capacity->forWindow($week, CarbonImmutable::parse($week)->addDays(5)->toDateString(), [], $doc, $intakeId ?: null, $moves);
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $people = [];
        foreach ($cap['people'] as $id => $c) {
            if (isset($staff[$id])) {
                $people[] = ['id' => $id, 'name' => $c['name'], 'free' => $c['free_hours'], 'target' => $c['target_hours'], 'taskmandu' => ! empty($staff[$id]['employee_id']), 'employee_id' => (string) ($staff[$id]['employee_id'] ?? '')];
            }
        }
        usort($people, fn ($a, $b) => $b['free'] <=> $a['free']);

        return ['week' => $week, 'people' => $people];
    }

    private function planFor(array $doc, string $date): ?array
    {
        return collect($doc['plans'] ?? [])->first(fn ($p) => ($p['status'] ?? 'draft') !== 'closed' && ($p['start'] ?? '9999') <= $date && ($p['end'] ?? '0000') >= $date);
    }

    /**
     * One person's work for a week with the staged moves applied, plus who has room for each item.
     */
    public function room(string $week, string $personId, ?int $intakeId, array $moves): array
    {
        $doc = PmPlanWorkspace::current()->data ?? [];
        $week = $this->weekStart($week);
        $to = CarbonImmutable::parse($week)->addDays(5)->toDateString();
        $cap = $this->capacity->forWindow($week, $to, [], $doc, $intakeId, $moves);
        $person = $cap['people'][$personId] ?? null;
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $rank = ['low' => 0, 'medium' => 1, 'normal' => 1, 'high' => 2, 'critical' => 3, 'urgent' => 3];
        $items = [];
        foreach ($person['items'] ?? [] as $i) {
            $prio = mb_strtolower((string) ($i['priority'] ?? 'medium'));
            $active = in_array((string) ($i['status'] ?? ''), CapacityService::ACTIVE_STATUSES, true);
            $reason = null;
            if ($i['source'] === 'request') {
                $reason = 'Reserved by an approved request. Change it on that request.';
            } elseif ($i['source'] === 'taskmandu') {
                $card = PmCard::find($i['card_id'] ?? 0);
                if (! $card || ! $card->project_id || ! $card->task_id) {
                    $reason = 'Not a project task. Change it in Taskmandu.';
                } elseif (count(array_filter(array_map('trim', explode(',', (string) $card->assignee)))) > 1) {
                    $reason = 'Has several assignees. Change it in Taskmandu.';
                }
            }
            $items[] = $i + [
                'rank' => $rank[$prio] ?? 1, 'active' => $active, 'locked' => $reason,
                'can_defer' => ! $reason && ! $active,
                'suggest' => ! $reason && ! $active && ($rank[$prio] ?? 1) < 2,
            ];
        }
        usort($items, fn ($a, $b) => [$a['rank'], -$a['hours']] <=> [$b['rank'], -$b['hours']]);
        $targets = [];
        foreach ($cap['people'] as $id => $c) {
            if ($id === $personId || ! isset($staff[$id])) {
                continue;
            }
            $targets[] = ['id' => $id, 'name' => $c['name'], 'free' => $c['free_hours'], 'taskmandu' => ! empty($staff[$id]['employee_id'])];
        }
        usort($targets, fn ($a, $b) => $b['free'] <=> $a['free']);

        return ['week' => $week, 'to' => $to, 'person' => $person ? array_diff_key($person, ['items' => 1]) : null, 'items' => $items, 'targets' => $targets,
            'new_due' => CarbonImmutable::parse($week)->addDays(12)->toDateString()];
    }

    /**
     * Every change the staged moves would make, split by who owns the task.
     * Local = the plan in this app. Taskmandu = a real task that the team sees.
     */
    public function describeMoves(array $moves): array
    {
        $out = [];
        foreach ($moves as $m) {
            $row = ['source' => $m['source'], 'item_id' => (string) $m['item_id'], 'title' => $m['title'] ?? '', 'action' => $m['action'], 'from_id' => $m['from_id'], 'from_name' => $m['from_name'] ?? '', 'to_id' => $m['to_id'] ?? null, 'to_name' => $m['to_name'] ?? null, 'new_due' => $m['new_due'] ?? null, 'week' => $m['week'] ?? null, 'owner' => $m['source'] === 'taskmandu' ? 'taskmandu' : 'local'];
            if ($m['source'] === 'taskmandu') {
                $card = PmCard::query()->where('task_id', $m['item_id'])->first();
                $row['project'] = $card?->project_name;
                $row['old_due'] = $card?->due_at?->toDateString();
                $row['card_id'] = $card?->id;
            }
            $out[] = $row;
        }

        return $out;
    }

    /**
     * Apply the staged moves. Taskmandu first (if one fails nothing local is saved), then the local plan in one transaction.
     *
     * @return array<int, array> the changes that were made
     */
    public function applyMoves(PmIntake $intake, TaskmanduSync $sync, string $by, callable $saveIntake): array
    {
        $changes = $this->describeMoves($intake->staged_moves ?? []);
        $doc = PmPlanWorkspace::current()->data ?? [];
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $done = [];

        foreach ($changes as $c) {
            if ($c['owner'] !== 'taskmandu') {
                continue;
            }
            $card = PmCard::find($c['card_id'] ?? 0);
            if (! $card || ! $card->project_id) {
                throw new \RuntimeException("\"{$c['title']}\" is no longer a Taskmandu project task. Nothing was changed.");
            }
            $assigneeId = $staff[$c['action'] === 'move' ? $c['to_id'] : $c['from_id']]['employee_id'] ?? null;
            if (! $assigneeId) {
                throw new \RuntimeException("No Taskmandu employee for the person on \"{$c['title']}\". Nothing was changed.");
            }
            $due = $c['action'] === 'defer' ? $c['new_due'] : ($card->due_at?->toDateString() ?? '');
            try {
                $sync->updateProjectTask((string) $card->project_id, (string) $card->task_id, (string) $card->title, (string) $card->description, (string) $assigneeId, $by, (string) $due);
            } catch (\Throwable $e) {
                $applied = $done ? ' Already changed in Taskmandu: '.implode(', ', $done).'.' : '';
                throw new \RuntimeException("Taskmandu refused the change to \"{$c['title']}\": {$e->getMessage()}.{$applied} The request was not approved.");
            }
            $done[] = $c['title'];
        }

        \Illuminate\Support\Facades\DB::transaction(function () use ($changes, $intake, $saveIntake) {
            $ws = PmPlanWorkspace::query()->lockForUpdate()->first() ?? PmPlanWorkspace::current();
            $d = $ws->data ?? [];
            foreach ($changes as $c) {
                if ($c['owner'] === 'taskmandu') {
                    PmCard::where('id', $c['card_id'])->update($c['action'] === 'move'
                        ? ['assignee' => $c['to_name']]
                        : ['due_at' => $c['new_due']]);

                    continue;
                }
                foreach ($d['tasks'] ?? [] as $k => $t) {
                    if ((string) ($t['id'] ?? '') !== $c['item_id']) {
                        continue;
                    }
                    if ($c['action'] === 'move') {
                        $d['tasks'][$k]['who'] = $c['to_id'];
                    } else {
                        $d['tasks'][$k]['due'] = $c['new_due'];
                        $nextWeek = CarbonImmutable::parse($c['week'])->addDays(7)->toDateString();
                        foreach ($d['plans'] as $pk => $plan) {
                            $has = array_search((int) $c['item_id'], array_map('intval', $plan['tids'] ?? []), true);
                            if ($has !== false && ($plan['status'] ?? '') !== 'closed' && ($plan['start'] ?? '') <= $c['week'] && ($plan['end'] ?? '') >= $c['week'] && ($plan['end'] ?? '') < $nextWeek) {
                                $hours = $plan['allocations'][$c['item_id']] ?? null;
                                array_splice($d['plans'][$pk]['tids'], $has, 1);
                                unset($d['plans'][$pk]['allocations'][$c['item_id']]);
                                foreach ($d['plans'] as $nk => $np) {
                                    if (($np['status'] ?? 'draft') !== 'closed' && ($np['start'] ?? '9999') <= $nextWeek && ($np['end'] ?? '0000') >= $nextWeek) {
                                        $d['plans'][$nk]['tids'][] = (int) $c['item_id'];
                                        if ($hours !== null) {
                                            $d['plans'][$nk]['allocations'][$c['item_id']] = $hours;
                                        }
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if ($changes) {
                $ws->data = $d;
                $ws->revision = ((int) $ws->revision) + 1;
                $ws->save();
            }
            $saveIntake(array_map(fn ($c) => $c + ['at' => now()->toIso8601String()], $changes));
        });

        return $changes;
    }

    private function n(float $v): string
    {
        return rtrim(rtrim(number_format($v, 1, '.', ''), '0'), '.') ?: '0';
    }
}
