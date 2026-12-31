<?php

namespace Tests\Feature;

use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\User;
use App\Services\Pm\ArchiveService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmOperationArchiveTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake();
        $this->actingAs(User::factory()->create());
    }

    private function seedPlan(string $status = 'completed', ?PmOperationGoal $goal = null): array
    {
        $goal ??= PmOperationGoal::create(['title' => 'Goal', 'goal_type' => 'business_goal', 'priority' => 'high', 'status' => 'completed', 'description' => 'Long goal text']);
        $plan = PmOperationPlan::create(['title' => 'Old plan', 'goal_id' => $goal->id, 'status' => $status, 'priority' => 'high', 'objective' => 'Secret objective',
            'proposed_tasks' => [['title' => 'T', 'description' => "one\ntwo"]], 'timeline' => []]);
        $plan->roadmapItems()->create(['goal_id' => $goal->id, 'title' => 'Done task', 'description' => 'Heavy', 'item_type' => 'milestone', 'sequence' => 0, 'status' => 'completed',
            'task_details' => ['estimate_hours' => 5, 'owner_name' => 'Dev A', 'notes' => 'long', 'subtasks' => [['title' => 's']]]]);

        return [$goal, $plan];
    }

    /** Everything progress, budget and hours are worked out from. */
    private function counted(): string
    {
        return collect($this->getJson('/pm/api/operation/plans')->assertOk()->json('plans'))->map(fn ($p) => [
            $p['status'], $p['goal_id'], $p['goal_ids'],
            collect($p['proposed_tasks'])->map(fn ($t) => count($t['checklist'] ?? preg_split('/\R/', $t['description']))),
            collect($p['roadmap_items'])->map(fn ($m) => [$m['status'], $m['goal_id'], $m['task_details']['estimate_hours'], $m['task_details']['owner_name']]),
        ])->toJson();
    }

    public function test_archiving_keeps_the_counted_values_and_restore_brings_back_the_text(): void
    {
        [$goal, $plan] = $this->seedPlan();
        $before = $this->counted();
        $updated = $plan->fresh()->updated_at;

        $this->postJson('/pm/api/operation/archive-completed')->assertOk()->assertExactJson(['plans' => 1, 'goals' => 1]);

        $this->assertSame($before, $this->counted());
        $this->assertSame('completed', $plan->fresh()->status);
        $this->assertEquals($updated, $plan->fresh()->updated_at);
        $stub = $this->getJson('/pm/api/operation/plans')->json('plans.0');
        $this->assertNull($stub['objective']);
        $this->assertNull($stub['roadmap_items'][0]['description']);
        $this->assertNull($this->getJson('/pm/api/operation/goals')->json('goals.0.description'));
        $this->getJson('/pm/api/operation/archived')->assertOk()->assertJsonPath('plans.0.objective', 'Secret objective')->assertJsonPath('goals.0.description', 'Long goal text');
        $this->getJson('/pm/api/operation/archived?q=done+task')->assertJsonPath('total', 1);
        $this->getJson('/pm/api/operation/archived?q=nothing')->assertJsonPath('total', 0);
        $this->patchJson("/pm/api/operation/plans/{$plan->id}", ['title' => 'x'])->assertStatus(422);

        $this->postJson("/pm/api/operation/plans/{$plan->id}/restore")->assertOk();
        $this->assertNull($plan->fresh()->archived_at);
        $this->assertNull($goal->fresh()->archived_at);
        // Restored work gets a fresh waiting period.
        $this->assertSame(['plans' => 0, 'goals' => 0], app(ArchiveService::class)->archiveOperations(14));
    }

    public function test_daily_job_waits_14_days_and_reopening_unarchives(): void
    {
        [$goal, $plan] = $this->seedPlan();
        $this->artisan('pm:archive')->assertSuccessful();
        $this->assertNull($plan->fresh()->archived_at);

        $this->travel(15)->days();
        $this->artisan('pm:archive')->assertSuccessful();
        $this->assertNotNull($plan->fresh()->archived_at);
        $this->assertNotNull($goal->fresh()->archived_at);

        $plan->fresh()->update(['status' => 'in_progress']);
        $this->assertNull($plan->fresh()->archived_at);
        $this->assertNull($plan->fresh()->completed_at);
    }

    public function test_a_goal_with_an_open_plan_stays_and_archived_plans_are_paged(): void
    {
        [$goal] = $this->seedPlan();
        $this->seedPlan('draft', $goal);
        $this->assertSame(['plans' => 1, 'goals' => 0], app(ArchiveService::class)->archiveOperations(null));
        $this->postJson("/pm/api/operation/goals/{$goal->id}/archive")->assertStatus(422);

        for ($i = 0; $i < 54; $i++) $this->seedPlan();
        app(ArchiveService::class)->archiveOperations(null);
        $this->getJson('/pm/api/operation/archived')->assertJsonCount(50, 'plans')->assertJsonPath('more', true);
        $this->getJson('/pm/api/operation/archived?page=2')->assertJsonCount(5, 'plans')->assertJsonPath('more', false);
    }
}
