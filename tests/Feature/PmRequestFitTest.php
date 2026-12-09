<?php

namespace Tests\Feature;

use App\Models\PmCard;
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
            'staff' => [['id' => 'E1', 'name' => 'Ashim Rai', 'monthly' => 173333.33, 'weekly' => 40, 'util' => 100]],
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

    public function test_request_can_be_captured_before_project_selection_or_estimation(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->postJson('/pm/api/intakes', [
            'kind' => 'request',
            'title' => 'Urgent client landing page update',
            'source_type' => 'client',
            'client_name' => 'Acme Events',
            'priority' => 'high',
        ])->assertCreated()
            ->assertJsonPath('intake.status', 'received')
            ->assertJsonPath('intake.client_name', 'Acme Events')
            ->assertJsonPath('intake.estimate_hours', null);

        $this->assertSame([], $response->json('intake.allocations'));
        $this->assertDatabaseHas('pm_intakes', [
            'title' => 'Urgent client landing page update',
            'client_name' => 'Acme Events',
            'status' => 'received',
        ]);
    }

    public function test_over_capacity_only_warns_and_never_blocks_approval(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $i = $this->intake(['estimate_hours' => 50, 'allocations' => $this->alloc(50)]);   // free is 40 (full week), request needs 50

        $this->actingAs($user)->postJson("/pm/api/intakes/{$i->id}/fit")
            ->assertOk()->assertJsonPath('fit.ok', true)->assertJsonPath('fit.weeks.0.people.0.free', 40)
            ->assertJsonPath('fit.weeks.0.people.0.over_by', 10);
        $fit = $this->actingAs($user)->postJson("/pm/api/intakes/{$i->id}/fit")->json('fit');
        $this->assertStringContainsString('40 h free', implode(' ', $fit['warnings']));

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['status' => 'approved'])->assertOk();
        $this->assertSame('approved', $i->fresh()->status);
    }

    public function test_approved_request_takes_room_for_the_next_one(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $a = $this->intake(['estimate_hours' => 20, 'allocations' => $this->alloc(20)]);
        $this->actingAs($user)->patchJson("/pm/api/intakes/{$a->id}", ['status' => 'approved'])->assertOk();

        $b = $this->intake(['title' => 'Other', 'estimate_hours' => 30, 'allocations' => $this->alloc(30)]);   // free is now 20
        $this->actingAs($user)->postJson("/pm/api/intakes/{$b->id}/fit")
            ->assertOk()->assertJsonPath('fit.ok', true)->assertJsonPath('fit.weeks.0.people.0.free', 20)->assertJsonPath('fit.weeks.0.people.0.over_by', 10);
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

    private function twoPeopleWithWork(): array
    {
        $this->workspace([
            'staff' => [
                ['id' => 'E1', 'name' => 'Ashim Rai', 'employee_id' => 'E1', 'monthly' => 173333.33, 'weekly' => 40, 'util' => 100],
                ['id' => 'E2', 'name' => 'Bina Rai', 'employee_id' => 'E2', 'monthly' => 173333.33, 'weekly' => 40, 'util' => 100],
            ],
            'plans' => [
                ['id' => 1, 'name' => 'W1', 'start' => '2026-11-29', 'end' => '2026-12-04', 'status' => 'approved', 'tids' => [10, 11], 'allocations' => ['10' => 14, '11' => 10]],
                ['id' => 2, 'name' => 'W2', 'start' => '2026-12-06', 'end' => '2026-12-11', 'status' => 'draft', 'tids' => [], 'allocations' => []],
            ],
            'tasks' => [
                ['id' => 10, 'pid' => 1, 'title' => 'Big job', 'who' => 'E1', 'due' => '2026-12-03', 'pri' => 'High', 'st' => 'todo', 'subs' => [['hrs' => 14]]],
                ['id' => 11, 'pid' => 1, 'title' => 'Small job', 'who' => 'E1', 'due' => '2026-12-03', 'pri' => 'Low', 'st' => 'todo', 'subs' => [['hrs' => 10]]],
            ],
        ]);

        return [User::factory()->create(), $this->intake(['estimate_hours' => 10, 'allocations' => [['week' => '2026-11-29', 'person_id' => 'E1', 'name' => 'Ashim Rai', 'hours' => 10]]])];
    }

    public function test_staged_move_makes_room_and_apply_changes_the_plan_once(): void
    {
        [$user, $i] = $this->twoPeopleWithWork();   // over-capacity only warns now, so the move is optional


        $move = ['week' => '2026-11-29', 'source' => 'plan', 'item_id' => '11', 'title' => 'Small job', 'action' => 'move', 'from_id' => 'E1', 'from_name' => 'Ashim Rai', 'to_id' => 'E2', 'to_name' => 'Bina Rai'];
        $this->actingAs($user)->postJson("/pm/api/intakes/{$i->id}/fit", ['staged_moves' => [$move]])->assertOk()->assertJsonPath('fit.ok', true);
        $this->assertSame('E1', PmPlanWorkspace::current()->data['tasks'][1]['who']);   // staged only, nothing saved

        $room = $this->actingAs($user)->postJson("/pm/api/intakes/{$i->id}/room", ['week' => '2026-11-29', 'person_id' => 'E1'])->assertOk()->json();
        $this->assertSame('11', $room['items'][0]['id']);                 // lowest priority first
        $this->assertTrue($room['items'][0]['suggest']);
        $this->assertFalse(collect($room['items'])->firstWhere('id', '10')['suggest']);   // High is never suggested

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['staged_moves' => [$move], 'status' => 'approved'])->assertOk();
        $this->assertSame('E2', PmPlanWorkspace::current()->data['tasks'][1]['who']);
        $fresh = $i->fresh();
        $this->assertSame('approved', $fresh->status);
        $this->assertNull($fresh->staged_moves);
        $this->assertCount(1, $fresh->applied_moves);
    }

    public function test_taskmandu_changes_need_a_confirmation_and_nothing_is_written_without_it(): void
    {
        [$user, $i] = $this->twoPeopleWithWork();
        $card = PmCard::create(['external_id' => 'x9', 'task_id' => 'T9', 'project_id' => 'P9', 'project_name' => 'Proj', 'title' => 'Live task', 'assignee' => 'Ashim Rai', 'status' => 'Assigned', 'due_at' => '2026-12-03', 'estimated_hours' => 8, 'review_status' => 'NONE', 'priority' => 'Low']);
        $move = ['week' => '2026-11-29', 'source' => 'taskmandu', 'item_id' => 'T9', 'title' => 'Live task', 'action' => 'move', 'from_id' => 'E1', 'from_name' => 'Ashim Rai', 'to_id' => 'E2', 'to_name' => 'Bina Rai'];
        $i->update(['allocations' => [['week' => '2026-11-29', 'person_id' => 'E1', 'name' => 'Ashim Rai', 'hours' => 4]], 'estimate_hours' => 4]);

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['staged_moves' => [$move], 'status' => 'approved'])
            ->assertStatus(422)->assertJsonPath('needs_confirmation', true)->assertJsonPath('changes.0.owner', 'taskmandu');
        $this->assertSame('in_review', $i->fresh()->status);
        $this->assertSame('Ashim Rai', $card->fresh()->assignee);
    }

    public function test_tasks_first_unassigned_tasks_block_approval_and_free_hours_listed(): void
    {
        $this->workspace();
        $user = User::factory()->create();
        $i = $this->intake(['estimate_hours' => 10, 'allocations' => [
            ['week' => '2026-12-02', 'person_id' => 'E1', 'name' => 'Ashim Rai', 'hours' => 6, 'task' => 'Design'],
            ['week' => '2026-12-02', 'person_id' => 'unassigned', 'name' => '', 'hours' => 4, 'task' => 'QA'],
        ]]);
        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['status' => 'approved'])->assertStatus(422);

        $this->actingAs($user)->patchJson("/pm/api/intakes/{$i->id}", ['allocations' => [
            ['week' => '2026-12-02', 'person_id' => 'E1', 'name' => 'Ashim Rai', 'hours' => 6, 'task' => 'Design'],
            ['week' => '2026-12-02', 'person_id' => 'E1', 'name' => 'Ashim Rai', 'hours' => 4, 'task' => 'QA'],
        ], 'status' => 'approved'])->assertOk();

        $free = $this->actingAs($user)->postJson('/pm/api/intake-free', ['week' => '2026-12-02'])->assertOk()->json('people');
        $this->assertEquals(30, $free[0]['free']);            // 40 h week - 10 reserved (two tasks counted separately)
    }
}
