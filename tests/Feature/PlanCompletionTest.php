<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\PmQaTaskReview;
use App\Models\User;
use App\Services\Pm\PlanCompletion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PlanCompletionTest extends TestCase
{
    use RefreshDatabase;

    private PmOperationGoal $goal;

    private PmCard $card;

    private PmOperationPlan $plan;

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake();
        $this->goal = PmOperationGoal::create(['title' => 'Goal', 'goal_type' => 'business_goal', 'priority' => 'high', 'status' => 'active']);
        $this->plan = PmOperationPlan::create(['title' => 'Plan', 'goal_id' => $this->goal->id, 'status' => 'in_progress', 'priority' => 'high', 'proposed_tasks' => [], 'timeline' => []]);
        $this->card = PmCard::create(['external_id' => 'task:1', 'task_id' => '1', 'title' => 'Build', 'status' => 'Completed', 'review_status' => 'NONE']);
        $this->plan->roadmapItems()->create(['goal_id' => $this->goal->id, 'title' => 'Build', 'item_type' => 'milestone', 'sequence' => 0, 'status' => 'completed', 'task_card_id' => $this->card->id]);
    }

    private function passQa(): void
    {
        DB::table('pm_qa_task_reviews')->insert(['external_id' => 'task:1', 'task_id' => '1', 'task_title' => 'Build', 'task_status' => 'Completed', 'trigger_status' => 'In Review', 'qa_status' => 'Passed', 'qa_stage' => 'Passed', 'created_at' => now(), 'updated_at' => now()]);
    }

    private function statuses(): array
    {
        return [$this->plan->fresh()->status, $this->goal->fresh()->status];
    }

    public function test_completed_without_qa_passed_is_not_finished(): void
    {
        PlanCompletion::run();
        $this->assertSame(['in_progress', 'active'], $this->statuses());

        $this->actingAs(User::factory()->create());
        $this->getJson('/pm/api/operation/plans')->assertOk()->assertJsonPath('plans.0.roadmap_items.0.task.qa_passed', false);
    }

    public function test_qa_passed_completes_plan_and_goal_and_archives_after_14_days(): void
    {
        $this->passQa();
        PlanCompletion::run();
        $this->assertSame(['completed', 'completed'], $this->statuses());

        $this->artisan('pm:archive')->assertSuccessful();
        $this->assertNull($this->plan->fresh()->archived_at);

        $this->travel(15)->days();
        $this->artisan('pm:archive')->assertSuccessful();
        $this->assertNotNull($this->plan->fresh()->archived_at);
        $this->assertNotNull($this->goal->fresh()->archived_at);
    }

    public function test_one_open_plan_keeps_the_goal_open_and_reopening_reverses(): void
    {
        $this->passQa();
        $other = PmOperationPlan::create(['title' => 'Other', 'goal_id' => $this->goal->id, 'status' => 'approved', 'priority' => 'high', 'proposed_tasks' => [], 'timeline' => []]);
        PlanCompletion::run();
        $this->assertSame(['completed', 'active'], $this->statuses());

        $other->delete();
        PlanCompletion::run();
        $this->assertSame(['completed', 'completed'], $this->statuses());

        $this->plan->roadmapItems()->create(['goal_id' => $this->goal->id, 'title' => 'More', 'item_type' => 'milestone', 'sequence' => 1, 'status' => 'planned']);
        PlanCompletion::run();
        $this->assertSame(['in_progress', 'active'], $this->statuses());
        $this->assertNull($this->plan->fresh()->completed_at);
    }

    public function test_completion_set_by_hand_is_left_alone(): void
    {
        $this->plan->update(['status' => 'completed']);
        PlanCompletion::run();
        $this->assertSame('completed', $this->plan->fresh()->status);
    }
}
