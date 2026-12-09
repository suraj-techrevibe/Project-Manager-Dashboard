<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Models\PmIntake;
use App\Models\PmPlanWorkspace;
use Carbon\CarbonImmutable;

/**
 * The one place that works out a person's capacity, used hours and free hours for a window.
 *
 * Everything else (Team > Capacity, Plan Manager Utilization, the request fit-check, the digest)
 * reads this result instead of doing its own sums.
 *
 * Used hours = hours planned in open Plan Manager plans that overlap the window
 *            + open Taskmandu work due by the end of the window (overdue included)
 *            + open Taskmandu work that is In Progress / In Review / Blocked, whatever its due date.
 * A Taskmandu task the plan itself sent is counted once, through the plan.
 * An open Taskmandu task with no estimate counts as the default task hours and is flagged "assumed".
 */
class CapacityService
{
    public const ACTIVE_STATUSES = ['In Progress', 'In Review', 'Blocked'];

    /** Sunday to Friday of the working week that contains $date. Saturday rolls to the week that starts the next day. */
    public function week(?string $date = null): array
    {
        $d = CarbonImmutable::parse($date ?? now()->toDateString())->startOfDay();
        $from = $d->dayOfWeek === 6 ? $d->addDay() : $d->subDays($d->dayOfWeek);

        return [$from->toDateString(), $from->addDays(5)->toDateString()];
    }

    /** Days in the window that are working days (every day except Saturday), at least 1. */
    public function workingDays(string $from, string $to): int
    {
        $n = 0;
        for ($d = CarbonImmutable::parse($from); $d->lte(CarbonImmutable::parse($to)); $d = $d->addDay()) {
            if ($d->dayOfWeek !== 6) {
                $n++;
            }
        }

        return max(1, $n);
    }

    /**
     * @param  array<int, array{id?: string, employeeId?: string, name: string, weekly?: float, util?: float}>  $people
     * @param  array|null  $doc  Plan Manager document (staff, plans, tasks). Defaults to the saved one.
     * @return array{from: string, to: string, days: int, default_task_hours: float, people: array<string, array>}
     */
    public function forWindow(string $from, string $to, array $people = [], ?array $doc = null, ?int $excludeIntakeId = null, array $moves = []): array
    {
        $doc ??= PmPlanWorkspace::current()->data ?? [];
        $days = $this->workingDays($from, $to);
        $defaultHours = (float) config('pm.default_task_hours', 2);
        $weeklyDefault = (float) config('pm.weekly_capacity_hours', 40);
        $utilDefault = (float) config('pm.default_utilization', 100);

        // ---- people: the ones passed in, plus saved staff, plus anyone named on an open task
        $byId = [];
        $idByName = [];
        $add = function (array $p) use (&$byId, &$idByName, $weeklyDefault, $utilDefault) {
            $id = (string) ($p['id'] ?? $p['employeeId'] ?? '');
            $name = trim((string) ($p['name'] ?? ''));
            if ($id === '' || $name === '') {
                return;
            }
            $saved = $byId[$id] ?? [];
            $byId[$id] = [
                'id' => $id,
                'name' => $name,
                'weekly' => (float) ($p['weekly'] ?? $saved['weekly'] ?? $weeklyDefault),
                'util' => (float) ($p['util'] ?? $saved['util'] ?? $utilDefault),
            ];
            $idByName[mb_strtolower($name)] = $id;
        };
        foreach ($people as $p) {
            $add($p);
        }
        foreach ($doc['staff'] ?? [] as $s) {
            // The saved rate sheet only fills in what the caller did not pass.
            $id = (string) ($s['id'] ?? '');
            $merged = $byId[$id] ?? null;
            $add([
                'id' => $id,
                'name' => $merged['name'] ?? ($s['name'] ?? ''),
                'weekly' => $s['weekly'] ?? $merged['weekly'] ?? null,
                'util' => $s['util'] ?? $merged['util'] ?? null,
            ]);
        }

        $personFor = function (string $name) use (&$byId, &$idByName, $add): ?string {
            $key = mb_strtolower(trim($name));
            if ($key === '') {
                return null;
            }
            if (! isset($idByName[$key])) {
                $add(['id' => 'name:'.$key, 'name' => trim($name)]);
            }

            return $idByName[$key];
        };

        $ledger = [];   // person id => items
        $put = function (string $id, array $item) use (&$ledger) {
            $ledger[$id][] = $item;
        };

        // ---- plan work: open plans overlapping the window
        $plans = collect($doc['plans'] ?? [])
            ->filter(fn ($p) => ($p['status'] ?? 'draft') !== 'closed' && ($p['start'] ?? '9999') <= $to && ($p['end'] ?? '0000') >= $from)
            ->values();
        $tasks = collect($doc['tasks'] ?? [])->keyBy(fn ($t) => (int) ($t['id'] ?? 0));
        $planned = [];  // task id => hours (largest allocation across overlapping plans)
        foreach ($plans as $plan) {
            foreach ($plan['tids'] ?? [] as $tid) {
                $t = $tasks->get((int) $tid);
                if (! $t || in_array($t['st'] ?? 'todo', ['done', 'cancelled', 'archived'], true)) {
                    continue;
                }
                $own = array_sum(array_map(fn ($s) => max(0, (float) ($s['hrs'] ?? 0)), $t['subs'] ?? []));
                $h = max(0, (float) ($plan['allocations'][(string) $tid] ?? $own));
                $planned[(int) $tid] = max($planned[(int) $tid] ?? 0, $h);
            }
        }
        $tmStatus = PmCard::query()
            ->whereIn('task_id', collect($planned)->keys()->map(fn ($id) => (string) ($tasks->get($id)['tmid'] ?? ''))->filter()->all())
            ->pluck('status', 'task_id');
        $planTmids = [];
        foreach ($planned as $tid => $h) {
            $t = $tasks->get($tid);
            $tmid = (string) ($t['tmid'] ?? '');
            if ($tmid !== '' && in_array($tmStatus[$tmid] ?? '', ['Completed', 'Cancelled'], true)) {
                continue;
            }
            if ($tmid !== '') {
                $planTmids[$tmid] = true;
            }
            $who = (string) ($t['who'] ?? '');
            if ($who === '' || $h <= 0) {
                continue;
            }
            if (! isset($byId[$who])) {
                continue;
            }
            $put($who, ['source' => 'plan', 'id' => (string) $tid, 'title' => (string) ($t['title'] ?? ''), 'project_id' => $t['pid'] ?? null, 'hours' => $h, 'assumed' => false, 'due' => ($t['due'] ?? '') ?: null, 'priority' => $t['pri'] ?? null, 'status' => $t['st'] ?? 'todo', 'url' => null]);
        }

        // ---- Taskmandu work (the local mirror)
        $cards = PmCard::query()
            ->whereNotNull('assignee')
            ->where(fn ($q) => $q->whereNull('status')->orWhereNotIn('status', ['Completed', 'Cancelled']))
            ->get();
        foreach ($cards as $c) {
            if ($c->task_id && isset($planTmids[(string) $c->task_id])) {
                continue;
            }
            $due = $c->due_at?->toDateString();
            if (! (($due && $due <= $to) || in_array((string) $c->status, self::ACTIVE_STATUSES, true))) {
                continue;
            }
            $names = array_values(array_filter(array_map('trim', explode(',', (string) $c->assignee))));
            if (! $names) {
                continue;
            }
            $est = (float) $c->estimated_hours;
            $assumed = $est <= 0;
            $each = ($assumed ? $defaultHours : $est) / count($names);
            foreach ($names as $name) {
                $id = $personFor($name);
                if ($id) {
                    $put($id, ['source' => 'taskmandu', 'id' => (string) ($c->task_id ?: $c->id), 'card_id' => $c->id, 'title' => (string) $c->title, 'project_id' => $c->project_id, 'project_name' => $c->project_name, 'hours' => $each, 'assumed' => $assumed, 'due' => $due, 'priority' => $c->priority, 'status' => $c->status, 'url' => $c->url]);
                }
            }
        }

        // ---- approved requests: hours reserved for a week, so an approved request takes room immediately
        foreach (PmIntake::query()->where('kind', 'request')->where('status', 'approved')->whereNotNull('allocations')
            ->when($excludeIntakeId, fn ($q) => $q->where('id', '!=', $excludeIntakeId))->get() as $intake) {
            foreach ($intake->allocations ?? [] as $ai => $a) {
                $wk = (string) ($a['week'] ?? '');
                $h = max(0.0, (float) ($a['hours'] ?? 0));
                if ($wk === '' || $h <= 0 || $wk > $to || CarbonImmutable::parse($wk)->addDays(5)->toDateString() < $from) {
                    continue;
                }
                $pid = (string) ($a['person_id'] ?? '');
                if ($pid === IntakeFitService::UNASSIGNED) {
                    continue;
                }
                if (! isset($byId[$pid])) {
                    if ($pid === '' || trim((string) ($a['name'] ?? '')) === '') {
                        continue;
                    }
                    $add(['id' => $pid, 'name' => (string) $a['name']]);
                }
                $put($pid, ['source' => 'request', 'id' => 'r'.$intake->id.'-'.$ai, 'title' => trim((string) ($a['task'] ?? '')) ?: (string) $intake->title, 'project_id' => $intake->linked_project_id, 'hours' => $h, 'assumed' => false, 'due' => $intake->requested_due_at?->toDateString(), 'priority' => $intake->priority, 'status' => 'approved', 'url' => null]);
            }
        }

        // ---- what-if: staged moves / deferrals (nothing is saved by this; it only changes the numbers)
        foreach ($moves as $m) {
            $from = (string) ($m['from_id'] ?? '');
            $key = (string) ($m['source'] ?? '').':'.(string) ($m['item_id'] ?? '');
            foreach ($ledger[$from] ?? [] as $k => $item) {
                if ($item['source'].':'.$item['id'] !== $key) {
                    continue;
                }
                if (($m['action'] ?? '') === 'move' && ! empty($m['to_id'])) {
                    unset($ledger[$from][$k]);
                    $dest = (string) $m['to_id'];
                    if (! isset($byId[$dest])) {
                        $add(['id' => $dest, 'name' => (string) ($m['to_name'] ?? $dest)]);
                    }
                    $put($dest, $item);
                } elseif (($m['action'] ?? '') === 'defer' && ! empty($m['new_due']) && $to < (string) $m['new_due']
                    && ! in_array((string) ($item['status'] ?? ''), self::ACTIVE_STATUSES, true)) {
                    unset($ledger[$from][$k]);
                }
                break;
            }
        }

        // ---- leave already approved in Taskmandu (Sunday to Friday days inside the window), per Taskmandu employee id
        $away = [];
        if (config('services.taskmandu.base_url') && config('services.taskmandu.email')) {
            try {
                $away = app(TeamCalendarService::class)->leaveDaysByPerson($from, $to);
            } catch (\Throwable $e) {
                report($e);
            }
        }

        // ---- per person
        $out = [];
        foreach ($byId as $id => $p) {
            $leave = 0.0;
            $overhead = 0.0;
            foreach ($plans as $plan) {
                $leave = max($leave, (float) ($plan['availabilityAdjustments'][$id] ?? 0));
                $o = $plan['overhead'][$id] ?? [];
                $overhead = max($overhead, array_sum(array_map(fn ($k) => max(0, (float) ($o[$k] ?? 0)), ['meetings', 'qa', 'coordination', 'other'])));
            }
            // Approved Taskmandu leave counts as leave hours too. A manual adjustment above it still wins.
            $leave = max($leave, (float) ($away[(string) $id] ?? 0) * (float) config('pm.capacity.leave_hours_per_day', 6));
            $paid = max(0.0, $p['weekly'] / 6 * $days - $leave);
            $target = $paid * min(100, max(0, $p['util'])) / 100;
            $items = $ledger[$id] ?? [];
            $sum = fn (callable $f) => array_sum(array_map($f, $items));
            $planH = $sum(fn ($i) => $i['source'] === 'plan' ? $i['hours'] : 0);
            $tmH = $sum(fn ($i) => $i['source'] === 'taskmandu' ? $i['hours'] : 0);
            $assumedH = $sum(fn ($i) => $i['assumed'] ? $i['hours'] : 0);
            $reqH = $sum(fn ($i) => $i['source'] === 'request' ? $i['hours'] : 0);
            $used = $planH + $tmH + $reqH;
            $out[$id] = [
                'id' => $id,
                'name' => $p['name'],
                'weekly_hours' => round($p['weekly'], 2),
                'utilization' => round($p['util'], 2),
                'paid_hours' => round($paid, 2),
                'leave_hours' => round($leave, 2),
                'target_hours' => round($target, 2),
                'overhead_hours' => round($overhead, 2),
                'overhead_allowance' => round($paid - $target, 2),
                'plan_hours' => round($planH, 2),
                'taskmandu_hours' => round($tmH, 2),
                'request_hours' => round($reqH, 2),
                'assumed_hours' => round($assumedH, 2),
                'assumed_count' => count(array_filter($items, fn ($i) => $i['assumed'])),
                'used_hours' => round($used, 2),
                'free_hours' => round($target - $used, 2),
                'status' => $used > $paid ? 'over_paid' : ($used > $target ? 'over_target' : 'ok'),
                'items' => array_map(fn ($i) => $i + ['hours' => round($i['hours'], 2)], $items),
            ];
        }

        return ['from' => $from, 'to' => $to, 'days' => $days, 'default_task_hours' => $defaultHours, 'people' => $out];
    }
}
