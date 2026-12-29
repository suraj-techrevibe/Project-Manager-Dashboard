<?php

namespace Tests\Feature;

use App\Models\PmOperationPlan;
use App\Models\PmPlanWorkspace;
use App\Models\PmRoadmapItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmRoadmapExecutionTest extends TestCase
{
    use RefreshDatabase;

    private function plan(): array
    {
        $this->actingAs(User::factory()->create());
        $plan = PmOperationPlan::create(['title' => 'Launch', 'priority' => 'high', 'status' => 'draft']);
        $items = collect(['A', 'B', 'C'])->map(fn ($title, $i) => PmRoadmapItem::create(['plan_id' => $plan->id, 'title' => $title, 'sequence' => $i, 'task_details' => ['estimate_hours' => 3]]));

        return [$plan, $items];
    }

    public function test_reordering_a_filtered_list_leaves_hidden_milestones_in_place(): void
    {
        [$plan, $items] = $this->plan();

        $this->postJson("/pm/api/operation/plans/{$plan->id}/roadmap-items/reorder", ['ids' => [$items[2]->id, $items[0]->id]])->assertOk();

        $this->assertSame(['C', 'B', 'A'], $plan->roadmapItems()->orderBy('sequence')->pluck('title')->all());
    }

    public function test_milestones_join_a_new_week_once_and_nothing_reaches_taskmandu(): void
    {
        Http::fake();
        [, $items] = $this->plan();
        $body = ['week_id' => null, 'new_week_start' => '2027-01-03', 'items' => $items->take(2)->map(fn ($m) => ['id' => $m->id, 'project_name' => 'ADTax'])->all()];

        $this->postJson('/pm/api/operation/roadmap-week', $body)->assertOk()->assertJsonPath('added', 2);
        $week = PmPlanWorkspace::current()->data['plans'][0];
        $this->postJson('/pm/api/operation/roadmap-week', ['week_id' => $week['id'], 'new_week_start' => null] + $body)->assertOk()->assertJsonPath('added', 0);

        $doc = PmPlanWorkspace::current()->data;
        $this->assertSame(['A', 'B'], array_column($doc['tasks'], 'title'));
        $this->assertSame(array_column($doc['tasks'], 'id'), $doc['plans'][0]['tids']);
        $this->assertCount(1, $doc['projects']);
        $this->assertEquals(3, $doc['tasks'][0]['subs'][0]['hrs']);
        Http::assertNothingSent();
    }

    public function test_a_milestone_without_a_project_is_skipped(): void
    {
        [, $items] = $this->plan();

        $this->postJson('/pm/api/operation/roadmap-week', ['items' => [['id' => $items[0]->id]]])
            ->assertOk()->assertJsonPath('added', 0)->assertJsonCount(1, 'skipped');
    }
}
