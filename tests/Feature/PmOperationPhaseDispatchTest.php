<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmOperationPhaseDispatchTest extends TestCase
{
    use RefreshDatabase;

    public function test_approved_strategy_phase_can_link_a_taskmandu_task_without_changing_strategy_progress(): void
    {
        $this->actingAs(User::factory()->create());

        $planId = $this->postJson('/pm/api/operation/plans', [
            'title' => 'Website improvement strategy',
            'proposed_tasks' => [[
                'title' => 'Improve homepage visual hierarchy',
                'description' => 'Refine heading scale and section spacing.',
                'checklist' => [
                    ['text' => 'Review heading scale', 'done' => false],
                    ['text' => 'Check section spacing', 'done' => false],
                ],
            ]],
        ])->assertCreated()->json('plan.id');

        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'submitted_for_approval',
        ])->assertOk();
        $this->postJson('/pm/api/operation/plans/'.$planId.'/transition', [
            'status' => 'approved',
            'approval_notes' => 'Approved for execution.',
        ])->assertOk();

        $card = PmCard::create([
            'external_id' => 'task:'.str_repeat('a', 24),
            'task_id' => str_repeat('a', 24),
            'title' => 'Update homepage heading typography',
            'description' => 'Apply the approved typography scale.',
            'assignee' => 'Ashim Magar',
            'status' => 'Assigned',
            'due_at' => now()->addDays(3)->toDateString(),
            'url' => 'https://taskmandu.example/tasks/'.str_repeat('a', 24),
        ]);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/phases/0/tasks', [
            'task_id' => $card->task_id,
            'card_id' => $card->id,
        ])->assertOk()
            ->assertJsonPath('plan.proposed_tasks.0.task_links.0.task_id', $card->task_id)
            ->assertJsonPath('plan.proposed_tasks.0.task_links.0.card_id', $card->id)
            ->assertJsonPath('plan.proposed_tasks.0.task_links.0.title', $card->title)
            ->assertJsonPath('plan.proposed_tasks.0.task_links.0.status', 'Assigned')
            ->assertJsonPath('plan.proposed_tasks.0.task_links.0.assignee', 'Ashim Magar')
            ->assertJsonPath('plan.proposed_tasks.0.checklist.0.done', false)
            ->assertJsonPath('plan.proposed_tasks.0.checklist.1.done', false);

        // The plan response reads current values from the existing PM task cache.
        $card->update(['status' => 'In Progress']);
        $this->getJson('/pm/api/operation/plans')
            ->assertOk()
            ->assertJsonPath('plans.0.proposed_tasks.0.task_links.0.status', 'In Progress');

        // A copied strategy is a fresh draft and must not point at the original live Taskmandu task.
        $this->postJson('/pm/api/operation/plans/'.$planId.'/duplicate')
            ->assertCreated()
            ->assertJsonPath('plan.status', 'draft')
            ->assertJsonPath('plan.proposed_tasks.0.task_links', [])
            ->assertJsonPath('plan.proposed_tasks.0.checklist.0.done', false);
    }

    public function test_draft_strategy_phase_cannot_be_linked_to_taskmandu_work(): void
    {
        $this->actingAs(User::factory()->create());

        $planId = $this->postJson('/pm/api/operation/plans', [
            'title' => 'Unapproved strategy',
            'proposed_tasks' => [['title' => 'Prepare a new landing page']],
        ])->assertCreated()->json('plan.id');

        $card = PmCard::create([
            'external_id' => 'task:'.str_repeat('b', 24),
            'task_id' => str_repeat('b', 24),
            'title' => 'Prepare landing page',
            'status' => 'Assigned',
        ]);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/phases/0/tasks', [
            'task_id' => $card->task_id,
            'card_id' => $card->id,
        ])->assertUnprocessable();

        $phase = \App\Models\PmOperationPlan::findOrFail($planId)->proposed_tasks[0];
        $this->assertArrayNotHasKey('task_links', $phase);
    }
}
