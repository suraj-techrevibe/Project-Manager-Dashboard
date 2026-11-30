<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmWeeklyPlan;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmWeeklyCarryOverTest extends TestCase
{
    use RefreshDatabase;

    public function test_unfinished_returns_only_assignments_that_are_still_open(): void
    {
        $done = PmCard::create(['external_id' => 'a', 'title' => 'Done task', 'status' => 'Completed']);
        $open = PmCard::create(['external_id' => 'b', 'title' => 'Open task', 'status' => 'In Progress']);
        $ticket = fn (string $title, ?int $card, string $state) => [
            'uid' => $title, 'title' => $title, 'description' => 'd', 'project_id' => null, 'project_name' => null,
            'project_confirmed' => false, 'assignee_employee_id' => 'e1', 'priority' => 'High', 'estimate_hours' => 4,
            'due_date' => '2026-11-27', 'release_now' => true, 'push_state' => $state, 'card_id' => $card,
        ];
        $plan = PmWeeklyPlan::create([
            'title' => 'Last week', 'week_start' => '2026-11-22', 'week_end' => '2026-11-27', 'status' => 'released',
            'tickets' => [$ticket('Finished', $done->id, 'released'), $ticket('Still open', $open->id, 'released'), $ticket('Never released', null, 'queued')],
        ]);

        $res = $this->actingAs(User::factory()->create())->getJson("/pm/api/weekly-plans/{$plan->id}/unfinished")->assertOk();

        $this->assertEqualsCanonicalizing(['Still open', 'Never released'], collect($res->json('tickets'))->pluck('title')->all());
        $this->assertSame('High', $res->json('tickets.0.priority'));
        $this->assertSame(4, $res->json('tickets.0.estimate_hours'));
    }
}
