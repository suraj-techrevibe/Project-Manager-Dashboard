<?php

namespace Tests\Unit\Checkin;

use App\Services\Pm\Checkin\CheckinRules as R;
use PHPUnit\Framework\TestCase;

class CheckinRulesTest extends TestCase
{
    private function w(array $facts): float
    {
        return array_sum(array_column(R::reasons($facts), 'weight'));
    }

    public function test_overdue_is_three_plus_half_a_point_per_day_capped_at_two(): void
    {
        $this->assertSame(3.5, $this->w(['overdue_days' => 1]));
        $this->assertSame(4.0, $this->w(['overdue_days' => 2]));
        $this->assertSame(5.0, $this->w(['overdue_days' => 4]));
        $this->assertSame(5.0, $this->w(['overdue_days' => 30]));
        $this->assertSame(0.0, $this->w(['overdue_days' => 0]));
    }

    public function test_each_single_reason_weight(): void
    {
        $this->assertSame(3.0, $this->w(['blocked' => true]));
        $this->assertSame(3.0, $this->w(['qa_failed' => true]));
        $this->assertSame(3.0, $this->w(['request_late' => true]));
        $this->assertSame(2.0, $this->w(['unassigned' => true]));
        $this->assertSame(2.0, $this->w(['awaiting_verification' => true]));
        $this->assertSame(2.0, $this->w(['followup_reached' => true]));
        $this->assertSame(1.0, $this->w(['no_estimate' => true]));
    }

    public function test_stuck_needs_three_days(): void
    {
        $this->assertSame(0.0, $this->w(['stuck_days' => 2]));
        $this->assertSame(2.0, $this->w(['stuck_days' => 3]));
    }

    public function test_due_within_two_days_only(): void
    {
        $this->assertSame(1.0, $this->w(['due_in_days' => 0]));
        $this->assertSame(1.0, $this->w(['due_in_days' => 2]));
        $this->assertSame(0.0, $this->w(['due_in_days' => 3]));
        $this->assertSame(0.0, $this->w(['due_in_days' => -1]));
    }

    public function test_waiting_four_days_is_one_six_days_is_two(): void
    {
        $this->assertSame(0.0, $this->w(['waiting_days' => 3]));
        $this->assertSame(1.0, $this->w(['waiting_days' => 4]));
        $this->assertSame(1.0, $this->w(['waiting_days' => 5]));
        $this->assertSame(2.0, $this->w(['waiting_days' => 6]));
        $this->assertSame(2.0, $this->w(['waiting_days' => 20]));
    }

    public function test_capacity_three_plus_one_per_five_hours_over(): void
    {
        $this->assertSame(0, (int) R::capacityWeight(0));
        $this->assertSame(3, (int) R::capacityWeight(0.5));
        $this->assertSame(3, (int) R::capacityWeight(4.9));
        $this->assertSame(4, (int) R::capacityWeight(5));
        $this->assertSame(5, (int) R::capacityWeight(12));
    }

    public function test_levels_for_team_and_project_thresholds(): void
    {
        $this->assertSame('Low', R::level(3.9, 'team'));
        $this->assertSame('Medium', R::level(4, 'team'));
        $this->assertSame('Medium', R::level(11.9, 'team'));
        $this->assertSame('High', R::level(12, 'team'));
        $this->assertSame('Medium', R::level(13.9, 'project'));
        $this->assertSame('High', R::level(14, 'project'));
        $this->assertSame('Low', R::level(0, 'project'));
    }

    public function test_reasons_add_up(): void
    {
        $this->assertSame(3.5 + 3 + 1 + 1, $this->w(['overdue_days' => 1, 'blocked' => true, 'no_estimate' => true, 'due_in_days' => 1]));
    }
}
