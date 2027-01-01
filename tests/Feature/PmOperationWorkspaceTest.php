<?php

namespace Tests\Feature;

use App\Models\PmBusiness;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmOperationWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    public function test_goal_records_support_business_links_and_automatic_or_manual_priority(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $business = PmBusiness::create(['name' => 'Techmandu', 'slug' => 'techmandu', 'status' => 'active']);

        $this->actingAs($user)->postJson('/pm/api/operation/goals', [
            'business_id' => $business->id,
            'title' => 'Launch the new storefront',
            'goal_type' => 'launch',
            'target_date' => now()->addDays(2)->toDateString(),
            'priority' => 'auto',
            'status' => 'active',
        ])->assertCreated()
            ->assertJsonPath('goal.business.name', 'Techmandu')
            ->assertJsonPath('goal.effective_priority', 'high');

        $goal = \App\Models\PmOperationGoal::firstOrFail();
        $this->patchJson('/pm/api/operation/goals/'.$goal->id, ['priority' => 'low'])
            ->assertOk()
            ->assertJsonPath('goal.effective_priority', 'low');

        $this->assertDatabaseHas('pm_operation_goals', ['id' => $goal->id, 'priority' => 'low']);
        Http::assertNothingSent();
    }

    public function test_plan_submission_feedback_and_revision_history_are_recorded_without_taskmandu_writes(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $business = PmBusiness::create(['name' => 'AdEvent', 'slug' => 'adevent', 'status' => 'active']);

        $planId = $this->actingAs($user)->postJson('/pm/api/operation/plans', [
            'business_id' => $business->id,
            'title' => 'Event launch plan',
            'objective' => 'Launch the event website',
            'proposed_tasks' => [[
                'title' => 'Prepare event landing page',
                'responsible' => 'Web team',
                'due_date' => now()->addDays(10)->toDateString(),
                'priority' => 'high',
            ]],
            'timeline' => [['milestone' => 'Website ready', 'date' => now()->addDays(8)->toDateString()]],
        ])->assertCreated()
            ->assertJsonPath('plan.status', 'draft')
            ->assertJsonCount(1, 'plan.proposed_tasks')
            ->json('plan.id');

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'submitted_for_approval',
            'change_reason' => 'Initial boss review',
        ])->assertOk()->assertJsonPath('plan.status', 'submitted_for_approval')
            ->assertJsonPath('plan.revision_count', 1);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'changes_requested',
            'boss_feedback' => 'Add a marketing launch sequence.',
        ])->assertOk()->assertJsonPath('plan.boss_comments', 'Add a marketing launch sequence.');

        $this->patchJson('/pm/api/operation/plans/'.$planId, [
            'proposed_approach' => 'Add a staged marketing launch sequence.',
        ])->assertOk()->assertJsonPath('plan.proposed_approach', 'Add a staged marketing launch sequence.')
            ->assertJsonPath('plan.revision_count', 2);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'submitted_for_approval',
        ])->assertOk()->assertJsonPath('plan.status', 'submitted_for_approval')
            ->assertJsonPath('plan.revision_count', 3);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'approved',
            'approval_notes' => 'Approved by boss.',
        ])->assertOk()->assertJsonPath('plan.status', 'approved');

        Http::assertNothingSent();
    }

    public function test_milestone_keeps_its_task_details(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'V1'])->json('plan.id');
        $task = ['owner_name' => 'Suraj', 'priority' => 'High', 'due_date' => '2027-01-13', 'estimate_hours' => 6, 'subtasks' => [['title' => 'Demo', 'due_date' => '2027-01-12']]];

        $item = $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Scope', 'task_details' => $task])
            ->assertCreated()->assertJsonPath('item.task_details.owner_name', 'Suraj')->assertJsonPath('item.task_details.subtasks.0.title', 'Demo')->json('item.id');

        $this->patchJson("/pm/api/operation/plans/{$plan}/roadmap-items/{$item}", ['status' => 'completed'])->assertOk()->assertJsonPath('item.task_details.estimate_hours', 6);
        $this->patchJson("/pm/api/operation/plans/{$plan}/roadmap-items/{$item}", ['task_details' => ['priority' => 'urgent']])->assertStatus(422);
    }

    public function test_a_plan_does_not_take_the_same_task_twice(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'V1'])->json('plan.id');
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Compress images'])->assertCreated();
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => ' compress  Images! '])->assertStatus(422);
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Compress videos'])->assertCreated();
    }

    public function test_milestone_status_follows_its_task(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'V1'])->json('plan.id');
        $card = \App\Models\PmCard::create(['title' => 'Build', 'task_id' => 'T1', 'status' => 'In Progress']);
        $item = $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Linked', 'task_card_id' => $card->id])->json('item.id');
        $hand = $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'By hand', 'status' => 'completed'])->json('item.id');
        $status = function (int $id) use ($plan) {
            \Illuminate\Support\Facades\Cache::flush(); // the sync is throttled between reads

            return collect($this->getJson("/pm/api/operation/plans/{$plan}/roadmap-items")->json('items'))->firstWhere('id', $id)['status'];
        };

        $this->assertSame('in_progress', $status($item));
        $card->update(['status' => 'Completed', 'review_status' => 'PENDING']);
        $this->assertSame('in_progress', $status($item));
        $card->update(['review_status' => 'APPROVED']);
        $this->assertSame('completed', $status($item));
        $card->update(['status' => 'Assigned', 'review_status' => 'CHANGES_REQUESTED']);
        $this->assertSame('planned', $status($item));
        $this->assertSame('completed', $status($hand));
    }

    public function test_linked_task_details_come_from_taskmandu(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'V1'])->json('plan.id');
        $card = \App\Models\PmCard::create(['title' => 'Old', 'task_id' => 'T9', 'status' => 'Assigned']);
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Old', 'task_card_id' => $card->id, 'task_details' => ['notes' => 'keep me']]);
        $card->update(['title' => 'Renamed', 'assignee' => 'Ram', 'priority' => 'High', 'due_at' => '2027-02-03', 'estimated_hours' => 5]);
        \Illuminate\Support\Facades\Cache::flush();

        $item = $this->getJson("/pm/api/operation/plans/{$plan}/roadmap-items")->json('items.0');

        $this->assertSame(['Renamed', '2027-02-03', 'Ram', 'High', 'keep me'], [$item['title'], $item['target_date'], $item['task_details']['owner_name'], $item['task_details']['priority'], $item['task_details']['notes']]);
        $this->assertEquals(5, $item['task_details']['estimate_hours']);
    }

    public function test_plan_status_transitions_reject_invalid_changes(): void
    {
        $user = User::factory()->create();
        $planId = $this->actingAs($user)->postJson('/pm/api/operation/plans', [
            'title' => 'Independent proposal',
        ])->assertCreated()->json('plan.id');

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'approved',
        ])->assertUnprocessable();

        $this->assertDatabaseHas('pm_operation_plans', ['id' => $planId, 'status' => 'draft']);
    }

    public function test_hand_added_businesses_are_listed_and_only_empty_ones_can_be_deleted(): void
    {
        $this->mock(\App\Services\Pm\TaskmanduSync::class, fn ($mock) => $mock->shouldReceive('listProjects')->andReturn([]));
        $this->actingAs(User::factory()->create());

        $id = $this->postJson('/pm/api/businesses', ['name' => 'AdConsult'])->assertCreated()->json('business.id');
        // A business the app made for itself (no creator, no project) stays out of the list.
        PmBusiness::create(['name' => 'Leftover', 'slug' => 'leftover', 'status' => 'active']);
        $this->getJson('/pm/api/businesses')->assertOk()->assertJsonCount(1, 'businesses')->assertJsonPath('businesses.0.name', 'AdConsult');

        $goal = $this->postJson('/pm/api/operation/goals', ['business_id' => $id, 'title' => 'Grow'])->assertCreated()->json('goal.id');
        $this->deleteJson('/pm/api/businesses/'.$id)->assertStatus(422);
        $this->deleteJson('/pm/api/operation/goals/'.$goal)->assertOk();
        $this->deleteJson('/pm/api/businesses/'.$id)->assertOk();
        $this->assertDatabaseMissing('pm_businesses', ['id' => $id]);
    }

    public function test_a_taskmandu_business_cannot_be_deleted(): void
    {
        $this->actingAs(User::factory()->create());
        $business = PmBusiness::create(['name' => 'AdTax', 'slug' => 'adtax', 'status' => 'active']);
        $business->projectLinks()->create(['taskmandu_project_id' => str_repeat('a', 24), 'taskmandu_project_name' => 'AdTax', 'is_primary' => true]);

        $this->deleteJson('/pm/api/businesses/'.$business->id)->assertStatus(422);
        $this->assertDatabaseHas('pm_businesses', ['id' => $business->id]);
    }

    public function test_goals_and_plans_can_be_reordered_without_taskmandu_writes(): void
    {
        Http::fake();
        $this->actingAs(User::factory()->create());

        $goalA = $this->postJson('/pm/api/operation/goals', ['title' => 'Goal A'])->assertCreated()->json('goal.id');
        $goalB = $this->postJson('/pm/api/operation/goals', ['title' => 'Goal B'])->assertCreated()->json('goal.id');
        $goalC = $this->postJson('/pm/api/operation/goals', ['title' => 'Goal C'])->assertCreated()->json('goal.id');

        $this->postJson('/pm/api/operation/goals/reorder', ['ids' => [$goalC, $goalA]])->assertOk()->assertJsonPath('ok', true);
        $this->assertSame([$goalC, $goalB, $goalA], \App\Models\PmOperationGoal::query()->orderBy('sequence')->pluck('id')->all());

        $planA = $this->postJson('/pm/api/operation/plans', ['title' => 'Plan A'])->assertCreated()->json('plan.id');
        $planB = $this->postJson('/pm/api/operation/plans', ['title' => 'Plan B'])->assertCreated()->json('plan.id');
        $planC = $this->postJson('/pm/api/operation/plans', ['title' => 'Plan C'])->assertCreated()->json('plan.id');

        $this->postJson('/pm/api/operation/plans/reorder', ['ids' => [$planC, $planA]])->assertOk()->assertJsonPath('ok', true);
        $this->assertSame([$planC, $planB, $planA], \App\Models\PmOperationPlan::query()->orderBy('sequence')->pluck('id')->all());

        $this->postJson('/pm/api/operation/goals/reorder', ['ids' => [$goalA, 999999]])->assertStatus(409);
        Http::assertNothingSent();
    }

    public function test_a_new_plan_and_goal_come_back_with_their_default_status_and_priority(): void
    {
        $this->actingAs(User::factory()->create());

        $this->postJson('/pm/api/operation/plans', ['title' => 'Bare plan'])->assertCreated()
            ->assertJsonPath('plan.status', 'draft')->assertJsonPath('plan.priority', 'auto');
        $this->postJson('/pm/api/operation/goals', ['title' => 'Bare goal'])->assertCreated()
            ->assertJsonPath('goal.status', 'active')->assertJsonPath('goal.goal_type', 'other');
    }

    public function test_editing_a_task_updates_its_weekly_plan_copy_until_it_is_sent(): void
    {
        $plan = \App\Models\PmOperationPlan::create(['title' => 'P']);
        $item = \App\Models\PmRoadmapItem::create(['plan_id' => $plan->id, 'title' => 'Old']);
        $copy = ['id' => 1, 'title' => 'Old', 'desc' => '', 'who' => '', 'due' => '', 'pri' => 'Medium', 'roadmap_item_id' => $item->id,
            'subs' => [['id' => 2, 'hrs' => 2], ['id' => 3, 'hrs' => 2]]];
        $row = \App\Models\PmPlanWorkspace::current();
        $row->update(['data' => ['staff' => [['id' => 's1', 'employee_id' => 'E1', 'name' => 'Dev']], 'tasks' => [$copy, ['tmid' => 'T1'] + $copy]]]);

        $this->actingAs(\App\Models\User::factory()->create())->patchJson("/pm/api/operation/plans/{$plan->id}/roadmap-items/{$item->id}", [
            'title' => 'New', 'task_details' => ['owner_id' => 'E1', 'estimate_hours' => 8, 'due_date' => '2027-01-05'],
        ])->assertOk();

        [$unsent, $sent] = $row->fresh()->data['tasks'];
        $this->assertSame(['New', 's1', '2027-01-05'], [$unsent['title'], $unsent['who'], $unsent['due']]);
        $this->assertEquals([4, 4], array_column($unsent['subs'], 'hrs'));
        $this->assertSame('Old', $sent['title']);
    }
}
