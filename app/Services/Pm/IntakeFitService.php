<?php

namespace App\Services\Pm;

use App\Models\PmIntake;
use App\Models\PmPlanWorkspace;
use Carbon\CarbonImmutable;

/**
 * "Fit into plan" check for a request. Free hours come from CapacityService only.
 * Allocations are a list of {week (Sunday date), person_id, name, hours}.
 */
class IntakeFitService
{
    public function __construct(private CapacityService $capacity) {}

    /** Turn any date into the Sunday that starts its working week. */
    public function weekStart(string $date): string
    {
        return $this->capacity->week($date)[0];
    }

    /**
     * @param  array<int, array{week: string, person_id: string, name?: string, hours: float|int}>  $allocations
     */
    public function check(?float $estimate, array $allocations, ?int $excludeIntakeId = null): array
    {
        $doc = PmPlanWorkspace::current()->data ?? [];
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $margin = min(90.0, max(0.0, (float) ($doc['margin'] ?? 0)));

        $rows = [];
        foreach ($allocations as $a) {
            $hours = max(0.0, (float) ($a['hours'] ?? 0));
            $pid = trim((string) ($a['person_id'] ?? ''));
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
        ksort($rows);

        $errors = [];
        $warnings = [];
        $weeks = [];
        $total = 0.0;
        $labour = 0.0;
        foreach ($rows as $week => $people) {
            $to = CarbonImmutable::parse($week)->addDays(5)->toDateString();
            $cap = $this->capacity->forWindow($week, $to, array_map(fn ($p) => ['id' => $p['person_id'], 'name' => $p['name']], array_values($people)), $doc, $excludeIntakeId);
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
                    $errors[] = "{$p['name']} has {$this->n(max(0.0, $free))} h free in the week of {$week}; this request needs {$this->n($p['hours'])} h.";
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
            $weeks[] = ['from' => $week, 'to' => $to, 'people' => $list];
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

    public function checkIntake(PmIntake $intake, ?float $estimate = null, ?array $allocations = null): array
    {
        return $this->check($estimate ?? ($intake->estimate_hours ?: null), $allocations ?? ($intake->allocations ?? []), $intake->id);
    }

    private function n(float $v): string
    {
        return rtrim(rtrim(number_format($v, 1, '.', ''), '0'), '.') ?: '0';
    }
}
