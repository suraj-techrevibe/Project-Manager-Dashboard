<?php

namespace Tests\Feature;

use App\Models\PmOperationPlan;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmOperationTickTest extends TestCase
{
    use RefreshDatabase;

    public function test_ticking_builds_the_checklist_and_adds_no_revision(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = PmOperationPlan::create(['title' => 'P', 'status' => 'submitted_for_approval', 'submitted_at' => now(),
            'proposed_tasks' => [['title' => 'T', 'description' => "- One\t\n\nTwo"]], 'timeline' => [['milestone' => 'M1']]]);
        $url = route('pm.operation.plans.tick', $plan);

        $this->patchJson($url, ['kind' => 'task', 'index' => 0, 'item' => 1, 'text' => 'Two', 'done' => true])->assertOk()
            ->assertJsonPath('plan.proposed_tasks.0.checklist.0.text', 'One')
            ->assertJsonPath('plan.proposed_tasks.0.checklist.1.done', true)
            ->assertJsonPath('plan.revision_count', 0);
        $this->patchJson($url, ['kind' => 'milestone', 'index' => 0, 'text' => 'M1', 'done' => true])->assertOk()->assertJsonPath('plan.timeline.0.done', true);
        $this->patchJson($url, ['kind' => 'task', 'index' => 0, 'item' => 0, 'text' => 'Wrong', 'done' => true])->assertStatus(409);

        // A normal edit keeps the ticks; a copy starts unticked.
        $tasks = $plan->fresh()->proposed_tasks;
        $this->patchJson(route('pm.operation.plans.update', $plan), ['proposed_tasks' => $tasks, 'timeline' => $plan->fresh()->timeline])->assertOk()
            ->assertJsonPath('plan.proposed_tasks.0.checklist.1.done', true)->assertJsonPath('plan.timeline.0.done', true);
        $this->postJson(route('pm.operation.plans.duplicate', $plan))->assertCreated()
            ->assertJsonPath('plan.proposed_tasks.0.checklist.1.done', false)->assertJsonPath('plan.timeline.0.done', false);
    }
}
