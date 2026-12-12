<?php

namespace App\Services\Pm\Checkin;

/**
 * Every Check-in risk weight and threshold lives here. Change a number, nothing else.
 * Documented in docs/CHECKIN-RULES.md and covered by tests/Unit/Checkin.
 */
final class CheckinRules
{
    /** Points each reason adds to an item. */
    public const WEIGHTS = [
        'overdue' => 3,               // plus OVERDUE_PER_DAY for each day late, capped at OVERDUE_EXTRA_MAX
        'blocked' => 3,
        'qa_failed' => 3,
        'request_late' => 3,
        'unassigned' => 2,
        'stuck' => 2,                 // in progress, no update for STUCK_DAYS or more
        'awaiting_verification' => 2, // marked done, not verified
        'subtasks_incomplete' => 2,   // added: done with open sub-tasks (the app already flags it)
        'followup_reached' => 2,      // action item whose follow-up date has come
        'waiting_long' => 2,          // action item waiting WAITING_LONG_DAYS or more
        'waiting' => 1,               // action item waiting WAITING_DAYS or more
        'due_soon' => 1,              // due within DUE_SOON_DAYS
        'no_estimate' => 1,
        'meeting_not_pushed' => 1,    // added: a meeting action never became a task
    ];

    public const LABELS = [
        'overdue' => 'overdue', 'blocked' => 'blocked', 'qa_failed' => 'failed QA', 'request_late' => 'request past due',
        'unassigned' => 'unassigned', 'stuck' => 'no update', 'awaiting_verification' => 'awaiting verification',
        'subtasks_incomplete' => 'open sub-tasks', 'followup_reached' => 'follow-up due', 'waiting_long' => 'waiting long',
        'waiting' => 'waiting', 'due_soon' => 'due soon', 'no_estimate' => 'no estimate', 'meeting_not_pushed' => 'not in Taskmandu',
        'over_capacity' => 'over capacity',
    ];

    public const OVERDUE_PER_DAY = 0.5;
    public const OVERDUE_EXTRA_MAX = 2;
    public const STUCK_DAYS = 3;
    public const DUE_SOON_DAYS = 2;
    public const WAITING_DAYS = 4;
    public const WAITING_LONG_DAYS = 6;

    /** Over weekly capacity: this many points, plus CAPACITY_POINTS_PER_STEP for each full CAPACITY_HOURS_STEP hours over. */
    public const CAPACITY_BASE = 3;
    public const CAPACITY_HOURS_STEP = 5;
    public const CAPACITY_POINTS_PER_STEP = 1;

    /** Only used to show "N leave days"; the capacity maths itself lives in CapacityService (config pm.capacity). */
    public const LEAVE_HOURS_PER_DAY = 6;

    /** An item at or above this weight is "risky"; below it, it is shown as working / waiting / other. */
    public const RISKY_MIN = 2;

    public const LEVELS = [
        'team' => ['high' => 12, 'medium' => 4],
        'project' => ['high' => 14, 'medium' => 4],
    ];

    /**
     * @param  array<string, mixed>  $f  facts: overdue_days, blocked, qa_failed, unassigned, stuck_days, awaiting_verification,
     *                                    due_in_days, no_estimate, followup_reached, waiting_days, request_late, subtasks_incomplete, meeting_not_pushed
     * @return array<int, array{code: string, label: string, weight: float}>
     */
    public static function reasons(array $f): array
    {
        $out = [];
        $add = function (string $code, float $weight) use (&$out) {
            $out[] = ['code' => $code, 'label' => self::LABELS[$code], 'weight' => $weight];
        };

        if (isset($f['overdue_days']) && $f['overdue_days'] >= 1) {
            $add('overdue', self::WEIGHTS['overdue'] + min(self::OVERDUE_EXTRA_MAX, $f['overdue_days'] * self::OVERDUE_PER_DAY));
        }
        foreach (['blocked', 'qa_failed', 'request_late', 'unassigned', 'awaiting_verification', 'subtasks_incomplete', 'followup_reached', 'meeting_not_pushed', 'no_estimate'] as $k) {
            if (! empty($f[$k])) {
                $add($k, self::WEIGHTS[$k]);
            }
        }
        if (isset($f['stuck_days']) && $f['stuck_days'] >= self::STUCK_DAYS) {
            $add('stuck', self::WEIGHTS['stuck']);
        }
        if (isset($f['due_in_days']) && $f['due_in_days'] >= 0 && $f['due_in_days'] <= self::DUE_SOON_DAYS) {
            $add('due_soon', self::WEIGHTS['due_soon']);
        }
        if (isset($f['waiting_days'])) {
            if ($f['waiting_days'] >= self::WAITING_LONG_DAYS) {
                $add('waiting_long', self::WEIGHTS['waiting_long']);
            } elseif ($f['waiting_days'] >= self::WAITING_DAYS) {
                $add('waiting', self::WEIGHTS['waiting']);
            }
        }

        return $out;
    }

    /** Points for a person over their weekly capacity. 0 when not over. */
    public static function capacityWeight(float $over): float
    {
        return $over > 0 ? self::CAPACITY_BASE + intdiv((int) floor($over), self::CAPACITY_HOURS_STEP) * self::CAPACITY_POINTS_PER_STEP : 0;
    }

    public static function level(float $weight, string $view): string
    {
        $t = self::LEVELS[$view];

        return $weight >= $t['high'] ? 'High' : ($weight >= $t['medium'] ? 'Medium' : 'Low');
    }
}
