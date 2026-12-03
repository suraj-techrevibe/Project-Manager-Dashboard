<?php

namespace Tests\Feature;

use App\Models\PmIntake;
use App\Models\PmPlanWorkspace;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmRequestFitTest extends TestCase
{
    use RefreshDatabase;

    private function workspace(array $extra = []): void
    {
        $w = PmPlanWorkspace::current();
        $w->data = $extra + [
            'staff' => [['id' => 'E1', 'name' => 'Ashim Rai', 'monthly' => 173333.33, 'weekly' => 40, 'util' => 70]],
            'plans' => [], 'tasks' => [], 'margin' => 20, 'nid' => 100,
        ];
        $w->save();
    }

    private function intake(array $o = []): PmIntake
    {
        return PmIntake::create($o + ['kind' => 'request', 'status' => 'in_review', 'priority' => 'medium', 'title' => 'Site fix', 'source_type' => 'boss', 'project_to_create' => 'Site fix']);
    }

    private function alloc(float $h, string $id = 'E1', string $name = 'Ashim Rai'): array
    {
        return [['week' => '2026-12-02', 'person_id' => $id, 'name' => $name, 'hours' => $h]];
    }

    public function test_approval_is_blocked_when_someone_would_exceed_free_hours(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $i = $this->intake(['estimate_hours' => 40, 'allocations' => $this->alloc(30)]);   // free is 28 (40 x 0.7)

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['status' => 'approved'])
            ->assertStatus(422)->assertJsonPath('fit.ok', false);
        $this->assertSame('in_review', $i->fresh()->status);

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['status' => 'approved', 'allocations' => $this->alloc(20)])->assertOk();
        $this->assertSame('approved', $i->fresh()->status);
    }

    public function test_approved_request_takes_room_for_the_next_one(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $a = $this->intake(['estimate_hours' => 20, 'allocations' => $this->alloc(20)]);
        $this->actingAs($user)->patchJson("/pm/api/intakes/{$a->id}", ['status' => 'approved'])->assertOk();

        $b = $this->intake(['title' => 'Other', 'estimate_hours' => 10, 'allocations' => $this->alloc(10)]);   // free is now 8
        $this->actingAs($user)->postJson("/pm/api/intakes/{$b->id}/fit")
            ->assertOk()->assertJsonPath('fit.ok', false)->assertJsonPath('fit.weeks.0.people.0.free', 8);
        $this->actingAs($user)->patchJson("/pm/api/intakes/{$b->id}", ['status' => 'approved'])->assertStatus(422);
    }

    public function test_needs_a_project_and_custom_names_are_allowed_unpriced(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $noProject = $this->intake(['project_to_create' => null, 'estimate_hours' => 5, 'allocations' => $this->alloc(5)]);
        $this->actingAs($user)->patchJson("/pm/api/intakes/{$noProject->id}", ['status' => 'approved'])->assertStatus(422);

        $custom = $this->intake(['estimate_hours' => 5, 'allocations' => $this->alloc(5, 'name:guest', 'Guest Person')]);
        $this->actingAs($user)->postJson("/pm/api/intakes/{$custom->id}/fit")->assertOk()->assertJsonPath('fit.ok', true)->assertJsonCount(1, 'fit.warnings');   // custom names are allowed, just unpriced
    }

    public function test_cost_and_quote(): void
    {
        $this->workspace();
        $i = $this->intake(['estimate_hours' => 10, 'allocations' => $this->alloc(10)]);
        $r = $this->actingAs(User::factory()->create())->postJson("/pm/api/intakes/{$i->id}/fit")->assertOk()->json('fit');
        $this->assertEqualsWithDelta(10000.0, $r['labour_cost'], 1);      // 173333.33 / (40 x 52/12) = 1000 / h, x 10 h
        $this->assertEqualsWithDelta(12500.0, $r['suggested_quote'], 1);  // 20% margin
    }

    public function test_migration_command_copies_once_and_leaves_json_alone(): void
    {
        $this->workspace(['plans' => [['id' => 1, 'start' => '2026-11-29', 'end' => '2026-12-04', 'status' => 'draft', 'tids' => []]],
            'requests' => [
                ['id' => 5, 'client_name' => 'Acme', 'project_name' => 'Web', 'scope' => 'Do it', 'deadline' => '2026-12-20', 'urgency' => 'high', 'estimate_hours' => 30, 'status' => 'capacity_review', 'notes' => '', 'plan_id' => 1, 'weekly_allocations' => ['E1' => 10]],
                ['id' => 6, 'client_name' => 'Beta', 'project_name' => 'App', 'scope' => 's', 'deadline' => '', 'urgency' => 'normal', 'estimate_hours' => 8, 'status' => 'approved', 'notes' => '', 'plan_id' => 1, 'weekly_allocations' => ['E1' => 8]],
            ]]);
        $before = PmPlanWorkspace::current()->data;
        $this->artisan('pm:migrate-client-requests')->assertSuccessful();
        $this->artisan('pm:migrate-client-requests')->assertSuccessful();

        $this->assertSame(2, PmIntake::count());
        $web = PmIntake::where('legacy_key', 'client:5')->first();
        $this->assertSame('in_review', $web->status);
        $this->assertSame('high', $web->priority);
        $this->assertSame('2026-11-29', $web->allocations[0]['week']);
        $this->assertNull(PmIntake::where('legacy_key', 'client:6')->first()->allocations);   // already in plan tasks, never counted twice
        $this->assertEquals($before, PmPlanWorkspace::current()->data);
    }
}
