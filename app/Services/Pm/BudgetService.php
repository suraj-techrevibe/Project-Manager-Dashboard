<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Models\PmCostRate;
use App\Models\PmCostSetting;
use App\Models\PmWeeklyPlan;
use Illuminate\Support\Collection;

/** Cost rates, budget totals and the hours weekly plans put against each business (Taskmandu project). */
class BudgetService
{
    private ?Collection $rates = null;

    private ?array $settings = null;

    /** @return array{weekly_hours:float,monthly_hours:float} Monthly hours = weekly hours x 52 / 12 (40 h a week is about 173.33). */
    public function settings(): array
    {
        if ($this->settings === null) {
            $weekly = (float) (PmCostSetting::query()->value('weekly_hours') ?? 40);
            $this->settings = ['weekly_hours' => $weekly, 'monthly_hours' => round($weekly * 52 / 12, 2)];
        }

        return $this->settings;
    }

    public function rates(): Collection
    {
        return $this->rates ??= PmCostRate::query()->orderBy('name')->get();
    }

    public function forget(): void
    {
        $this->rates = $this->settings = null;
    }

    public function hourly(float $monthlyCost): float
    {
        return round($monthlyCost / max(1, $this->settings()['weekly_hours'] * 52 / 12), 2);
    }

    /** Hourly cost for a person, found by Taskmandu employee id first, then by name. Null when no rate is set. */
    public function hourlyFor(?string $employeeId, ?string $name = null): ?float
    {
        $rate = filled($employeeId) ? $this->rates()->firstWhere('employee_id', $employeeId) : null;
        if (! $rate && filled($name)) {
            $rate = $this->rates()->firstWhere('name_key', self::key($name));
        }

        return $rate ? $this->hourly($rate->monthly_cost) : null;
    }

    public static function key(string $name): string
    {
        return mb_strtolower(preg_replace('/\s+/u', ' ', trim($name)));
    }

    /**
     * Estimate for a set of budget lines at today's rates. Contingency is added to both hours and cost.
     *
     * @param  array<int,array<string,mixed>>  $lines
     * @return array{lines:array<int,array<string,mixed>>,hours:float,amount:float,missing_rates:array<int,string>}
     */
    public function estimate(array $lines, float $contingencyPercent): array
    {
        $missing = [];
        $priced = [];
        $hours = 0.0;
        $amount = 0.0;

        foreach ($lines as $line) {
            $hourly = $this->hourlyFor($line['employee_id'] ?? null, $line['person'] ?? null);
            $lineHours = (float) ($line['hours'] ?? 0);
            if ($hourly === null && $lineHours > 0) {
                $missing[] = (string) ($line['person'] ?? '');
            }
            $hours += $lineHours;
            $amount += $lineHours * ($hourly ?? 0);
            $priced[] = [...$line, 'hourly_rate' => $hourly];
        }

        $factor = 1 + $contingencyPercent / 100;

        return [
            'lines' => $priced,
            'hours' => round($hours * $factor, 2),
            'amount' => round($amount * $factor, 2),
            'missing_rates' => array_values(array_unique($missing)),
        ];
    }

    /**
     * Every weekly assignment that sits on a project. Cancelled Taskmandu tasks are left out.
     * Draft weeks are priced at today's rate; submitted and later weeks keep the rate saved with them.
     *
     * @return array<int,array<string,mixed>>
     */
    public function usageEntries(): array
    {
        $plans = PmWeeklyPlan::query()->orderBy('week_start')->get();
        $cardIds = $plans->flatMap(fn ($p) => collect($p->tickets ?? [])->pluck('card_id'))->filter()->unique()->values();
        $cancelled = PmCard::query()->whereIn('id', $cardIds)->where('status', 'Cancelled')->pluck('id')->flip();

        $entries = [];
        foreach ($plans as $plan) {
            $editable = in_array($plan->status, ['draft', 'changes_requested'], true);
            foreach ($plan->tickets ?? [] as $t) {
                if (empty($t['project_id']) || (! empty($t['card_id']) && $cancelled->has($t['card_id']))) {
                    continue;
                }
                $current = $this->hourlyFor($t['assignee_employee_id'] ?? null);
                $entries[] = [
                    'plan_id' => $plan->id,
                    'week_start' => $plan->week_start?->toDateString(),
                    'week_end' => $plan->week_end?->toDateString(),
                    'uid' => $t['uid'] ?? '',
                    'carried_from' => $t['carried_from'] ?? null,
                    'project_id' => $t['project_id'],
                    'hours' => isset($t['estimate_hours']) ? (float) $t['estimate_hours'] : null,
                    'hourly_rate' => $editable ? $current : (isset($t['hourly_rate']) ? (float) $t['hourly_rate'] : $current),
                ];
            }
        }

        return $entries;
    }
}
