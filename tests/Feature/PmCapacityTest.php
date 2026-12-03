<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\User;
use App\Services\Pm\CapacityService;
use App\Services\Pm\FlagService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmCapacityTest extends TestCase
{
    use RefreshDatabase;

    private function card(string $title, string $status, ?string $due, ?float $hours, array $over = []): PmCard
    {
        static $n = 0;

        return PmCard::create($over + [
            'external_id' => 'x'.(++$n), 'task_id' => 't'.$n, 'project_id' => 'p1', 'title' => $title, 'assignee' => 'Ashim Rai',
            'status' => $status, 'due_at' => $due, 'estimated_hours' => $hours, 'review_status' => 'NONE',
        ]);
    }

    private function people(): array
    {
        return [['id' => 'E1', 'name' => 'Ashim Rai', 'weekly' => 40, 'util' => 70]];
    }

    private function doc(array $plan = [], array $task = []): array
    {
        return [
            'staff' => [],
            'plans' => [$plan + ['id' => 1, 'name' => 'W', 'start' => '2026-11-29', 'end' => '2026-12-04', 'status' => 'draft', 'tids' => [10], 'base' => []]],
            'tasks' => [$task + ['id' => 10, 'pid' => 1, 'title' => 'Planned job', 'who' => 'E1', 'due' => '2026-12-03', 'pri' => 'Medium', 'st' => 'todo', 'subs' => [['id' => 1, 'phase' => 'Build', 'title' => 'x', 'hrs' => 8, 'act' => '']]]],
        ];
    }

    public function test_the_working_week_is_sunday_to_friday_and_saturday_rolls_forward(): void
    {
        $svc = new CapacityService();
        $this->assertSame(['2026-11-29', '2026-12-04'], $svc->week('2026-12-02')); // Wednesday
        $this->assertSame(['2026-11-29', '2026-12-04'], $svc->week('2026-11-29')); // Sunday
        $this->assertSame(['2026-12-06', '2026-12-11'], $svc->week('2026-12-05')); // Saturday -> next week
        $this->assertSame(6, $svc->workingDays('2026-11-29', '2026-12-04'));
    }

    public function test_the_audit_example_gives_one_answer(): void
    {
        $this->card('A in progress', 'In Progress', '2026-12-03', 10);
        $this->card('B in progress, no due date', 'In Progress', null, 6);
        $this->card('C overdue, no estimate', 'Assigned', '2026-11-29', null);
        $this->card('D due Saturday', 'Assigned', '2026-12-05', 4);
        $this->card('E finished', 'Completed', '2026-12-02', 3);
        $this->card('F next week', 'Assigned', '2026-12-09', 9);

        $r = app(CapacityService::class)->forWindow('2026-11-29', '2026-12-04', $this->people(), $this->doc(['availabilityAdjustments' => ['E1' => 8]]))['people']['E1'];

        $this->assertEquals(32, $r['paid_hours']);          // 40 - 8 leave
        $this->assertEquals(22.4, $r['target_hours']);      // x 70%
        $this->assertEquals(8, $r['plan_hours']);
        $this->assertEquals(18, $r['taskmandu_hours']);     // A 10 + B 6 + C assumed 2
        $this->assertEquals(2, $r['assumed_hours']);
        $this->assertSame(1, $r['assumed_count']);
        $this->assertEquals(26, $r['used_hours']);
        $this->assertEquals(-3.6, $r['free_hours']);
        $this->assertSame('over_target', $r['status']);
    }

    public function test_a_task_the_plan_sent_is_counted_once(): void
    {
        $this->card('Sent from plan', 'In Progress', '2026-12-03', 5, ['task_id' => 'tm-77']);
        $r = app(CapacityService::class)->forWindow('2026-11-29', '2026-12-04', $this->people(), $this->doc([], ['tmid' => 'tm-77']))['people']['E1'];
        $this->assertEquals(8, $r['plan_hours']);
        $this->assertEquals(0, $r['taskmandu_hours']);
    }

    public function test_a_plan_task_whose_taskmandu_task_is_finished_is_not_counted(): void
    {
        $this->card('Finished', 'Completed', '2026-12-03', 5, ['task_id' => 'tm-88']);
        $r = app(CapacityService::class)->forWindow('2026-11-29', '2026-12-04', $this->people(), $this->doc([], ['tmid' => 'tm-88']))['people']['E1'];
        $this->assertEquals(0, $r['used_hours']);
    }

    public function test_a_closed_plan_and_a_plan_in_another_week_are_ignored(): void
    {
        $closed = app(CapacityService::class)->forWindow('2026-11-29', '2026-12-04', $this->people(), $this->doc(['status' => 'closed']))['people']['E1'];
        $other = app(CapacityService::class)->forWindow('2026-12-06', '2026-12-11', $this->people(), $this->doc())['people']['E1'];
        $this->assertEquals(0, $closed['plan_hours']);
        $this->assertEquals(0, $other['plan_hours']);
    }

    public function test_missing_estimates_use_the_configured_default_and_are_flagged(): void
    {
        config(['pm.default_task_hours' => 3]);
        $this->card('No estimate', 'Assigned', '2026-12-02', 0);
        $r = app(CapacityService::class)->forWindow('2026-11-29', '2026-12-04', $this->people(), ['plans' => [], 'tasks' => [], 'staff' => []])['people']['E1'];
        $this->assertEquals(3, $r['assumed_hours']);
        $this->assertTrue($r['items'][0]['assumed']);
    }

    public function test_team_capacity_and_the_endpoint_agree(): void
    {
        $this->card('A', 'In Progress', now()->toDateString(), 10);
        [$from, $to] = app(CapacityService::class)->week();
        $svc = app(CapacityService::class)->forWindow($from, $to, [], [])['people'];
        $row = collect(app(FlagService::class)->workload())->firstWhere('name', 'Ashim Rai');
        $this->assertEquals($svc['name:ashim rai']['used_hours'], $row['used_hours']);
        $this->assertEquals($svc['name:ashim rai']['free_hours'], $row['free_hours']);

        $this->actingAs(User::factory()->create());
        $res = $this->postJson('/pm/api/capacity', ['from' => '2026-11-29', 'to' => '2026-12-04', 'people' => $this->people(), 'doc' => $this->doc()])->assertOk();
        $this->assertEquals(8, $res->json('people.E1.plan_hours'));
        $this->assertSame(6, $res->json('days'));
    }
}
