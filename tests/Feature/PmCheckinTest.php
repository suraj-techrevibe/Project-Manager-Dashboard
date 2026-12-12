<?php

namespace Tests\Feature;

use App\Models\PmActionItem;
use App\Models\PmCard;
use App\Models\PmCheckin;
use App\Models\PmInvestigation;
use App\Models\PmIntake;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmCheckinTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::put('pm.employees', [
            ['employeeId' => 'e1', 'id' => 'e1', 'name' => 'Sooraj Yadav', 'designation' => 'Dev'],
            ['employeeId' => 'e2', 'id' => 'e2', 'name' => 'Ashim Rai', 'designation' => 'Dev'],
        ], 600);
    }

    private function card(array $o = []): PmCard
    {
        return PmCard::create($o + [
            'title' => 'Fix checkout', 'assignee' => 'Sooraj Yadav', 'status' => 'In Progress', 'project_name' => 'Salon Site',
            'due_at' => now()->subDays(2)->toDateString(), 'last_activity_at' => now(), 'estimated_hours' => 2, 'task_id' => uniqid('t'),
        ]);
    }

    public function test_guests_cannot_read_it(): void
    {
        $this->getJson('/pm/api/checkin')->assertUnauthorized();
    }

    public function test_overdue_task_shows_under_its_person_and_project_and_never_calls_taskmandu(): void
    {
        Http::fake();
        $u = User::factory()->create();
        $this->card();

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame('Sooraj Yadav', $r->json('team.0.name'));
        $this->assertSame('Fix checkout', $r->json('team.0.risky.0.title'));
        $this->assertSame('overdue', $r->json('team.0.risky.0.reasons.0.code'));
        $this->assertSame('Salon Site', $r->json('projects.0.name'));
        $this->assertSame(0, $r->json('unlinked.count'));
        Http::assertNothingSent();
    }

    public function test_item_matching_nobody_is_listed_as_unlinked_not_dropped(): void
    {
        $u = User::factory()->create();
        $this->card(['assignee' => null, 'project_name' => null, 'title' => 'Orphan']);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame(1, $r->json('unlinked.count'));
        $this->assertSame('Orphan', $r->json('unlinked.items.0.title'));
    }

    public function test_riskiest_person_comes_first(): void
    {
        $u = User::factory()->create();
        $this->card(['assignee' => 'Ashim Rai', 'title' => 'Calm', 'status' => 'Assigned', 'due_at' => now()->addDays(9)->toDateString()]);
        $this->card(['title' => 'Late', 'status' => 'Blocked']);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame(['Sooraj Yadav', 'Ashim Rai'], array_column($r->json('team'), 'name'));
    }

    public function test_investigation_and_late_request_are_linked(): void
    {
        $u = User::factory()->create();
        PmInvestigation::create(['project_id' => 'p1', 'project_name' => 'Salon Site', 'developer_name' => 'Ashim Rai', 'assigned_on' => now()->subDays(10)->toDateString(), 'due_date' => now()->subDay()->toDateString(), 'status' => 'in_progress']);
        PmIntake::create(['kind' => 'request', 'status' => 'received', 'title' => 'New menu', 'linked_project_name' => 'Salon Site', 'requested_due_at' => now()->subDays(3)->toDateString()]);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $ashim = collect($r->json('team'))->firstWhere('name', 'Ashim Rai');
        $this->assertSame('investigation', $ashim['risky'][0]['source']);
        $codes = collect($r->json('projects.0.risky'))->pluck('reasons.*.code')->flatten()->all();
        $this->assertContains('request_late', $codes);
    }

    public function test_ticks_are_stored_per_item_show_in_the_payload_and_can_be_cleared(): void
    {
        $u = User::factory()->create();
        $c = $this->card();
        $key = 'task:'.$c->task_id;

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'task', 'source_id' => $c->task_id, 'discussed' => true, 'note' => 'Ship Friday'])
            ->assertOk()->assertJsonPath('key', $key);
        $this->assertNotNull(PmCheckin::first()->discussed_at);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame('Ship Friday', $r->json('ticks.'.$key.'.note'));
        $this->assertNotNull($r->json('ticks.'.$key.'.discussed_at'));

        // A Taskmandu sync rewrites the card; the tick is keyed by the Taskmandu task id, so it stays.
        $c->update(['title' => 'Fix checkout (renamed)', 'last_activity_at' => now()]);
        $this->assertNotNull($this->actingAs($u)->getJson('/pm/api/checkin')->json('ticks.'.$key.'.discussed_at'));

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'task', 'source_id' => $c->task_id, 'discussed' => false, 'note' => ''])->assertOk()->assertJsonPath('tick', null);
        $this->assertSame(0, PmCheckin::count());
    }

    public function test_tick_validates_source(): void
    {
        $u = User::factory()->create();
        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'nonsense', 'source_id' => '1', 'discussed' => true])->assertStatus(422);
    }

    public function test_task_ticks_never_call_taskmandu(): void
    {
        Http::fake();
        $u = User::factory()->create();
        $c = $this->card();
        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'task', 'source_id' => $c->task_id, 'discussed' => true, 'fixed' => true])->assertOk();
        Http::assertNothingSent();
        $this->assertSame('In Progress', $c->fresh()->status);
    }

    public function test_discussed_on_action_item_writes_one_follow_up_and_keeps_the_chase_date(): void
    {
        $u = User::factory()->create();
        $a = PmActionItem::create(['user_id' => $u->id, 'kind' => 'Action', 'title' => 'Chase invoice', 'status' => 'Waiting', 'waiting_for' => 'Ashim Rai', 'follow_up_date' => now()->subDay()->toDateString(), 'source' => 'My Action List', 'priority' => 'Medium', 'organised_at' => now()]);

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'action', 'source_id' => (string) $a->id, 'discussed' => true, 'note' => 'He will send it Monday'])->assertOk();
        $a->refresh();
        $this->assertSame(1, $a->events()->where('type', 'follow_up')->count());
        $this->assertNotNull($a->last_followed_up_at);
        $this->assertSame(now()->subDay()->toDateString(), $a->follow_up_date->toDateString());

        // Ticking it again (or sending another note) must not write a second follow-up.
        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'action', 'source_id' => (string) $a->id, 'note' => 'edited'])->assertOk();
        $this->assertSame(1, $a->events()->count());
    }

    public function test_fixed_on_action_item_needs_confirm_then_marks_it_done(): void
    {
        $u = User::factory()->create();
        $a = PmActionItem::create(['user_id' => $u->id, 'kind' => 'Action', 'title' => 'Chase invoice', 'status' => 'Waiting', 'waiting_for' => 'Ashim Rai', 'source' => 'My Action List', 'priority' => 'Medium', 'organised_at' => now()]);

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'action', 'source_id' => (string) $a->id, 'fixed' => true])->assertStatus(422)->assertJsonPath('needs_confirm', true);
        $this->assertSame('Waiting', $a->fresh()->status);
        $this->assertSame(0, PmCheckin::count());

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'action', 'source_id' => (string) $a->id, 'fixed' => true, 'confirm' => true])->assertOk();
        $this->assertSame('Done', $a->fresh()->status);
        $this->assertNotNull($a->fresh()->completed_at);
    }

    public function test_another_users_action_item_is_not_reachable(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $a = PmActionItem::create(['user_id' => $owner->id, 'kind' => 'Action', 'title' => 'x', 'status' => 'Waiting', 'waiting_for' => 'Ashim Rai', 'source' => 'My Action List', 'priority' => 'Medium', 'organised_at' => now()]);

        $this->actingAs($other)->patchJson('/pm/api/checkin/ticks', ['source' => 'action', 'source_id' => (string) $a->id, 'discussed' => true])->assertNotFound();
    }

    public function test_waiting_action_item_appears_under_the_person_it_waits_on(): void
    {
        $u = User::factory()->create();
        PmActionItem::create(['user_id' => $u->id, 'kind' => 'Action', 'title' => 'Chase invoice', 'status' => 'Waiting', 'waiting_for' => 'ashim rai', 'follow_up_date' => now()->subDay()->toDateString(), 'source' => 'My Action List', 'priority' => 'Medium', 'organised_at' => now()]);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame('Ashim Rai', $r->json('team.0.name'));
        $this->assertSame('action', $r->json('team.0.risky.0.source'));
    }

    public function test_mark_as_checked_is_returned_next_time_and_reset_clears_only_discussed(): void
    {
        $u = User::factory()->create();
        $c = $this->card();
        $this->actingAs($u)->postJson('/pm/api/checkin/seen', ['view' => 'team', 'name' => 'Sooraj Yadav', 'weight' => 5.5, 'items' => ['task:'.$c->task_id => ['r' => ['overdue'], 's' => 'In Progress']]])->assertOk();

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame(5.5, (float) $r->json('seen.team:Sooraj Yadav.weight'));

        $this->actingAs($u)->patchJson('/pm/api/checkin/ticks', ['source' => 'task', 'source_id' => $c->task_id, 'discussed' => true, 'fixed' => true, 'note' => 'agreed'])->assertOk();
        $this->actingAs($u)->postJson('/pm/api/checkin/reset', ['keys' => ['task:'.$c->task_id]])->assertOk()->assertJsonPath('cleared', 1);
        $t = PmCheckin::first();
        $this->assertNull($t->discussed_at);
        $this->assertNotNull($t->fixed_at);
        $this->assertSame('agreed', $t->note);
    }

    public function test_tasks_waiting_for_review_get_their_own_qa_group_not_the_risky_list(): void
    {
        $u = User::factory()->create();
        $this->card(['title' => 'In review task', 'status' => 'In Review']); // overdue too, but still not risky
        $this->card(['title' => 'Done pending review', 'status' => 'Completed', 'review_status' => 'PENDING']);
        $this->card(['title' => 'Still working', 'status' => 'In Progress']);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertEqualsCanonicalizing(['In review task', 'Done pending review'], array_column($r->json('team.0.qa'), 'title'));
        $this->assertSame('In Review', $r->json('team.0.qa.0.detail'));
        $this->assertNotContains('In review task', array_column($r->json('team.0.risky'), 'title'));
    }

    public function test_qa_review_of_a_listed_task_is_not_repeated(): void
    {
        $u = User::factory()->create();
        $c = $this->card(['title' => 'Task creation Form', 'status' => 'In Review']);
        \App\Models\PmQaTaskReview::create(['task_id' => $c->task_id, 'task_title' => 'Task creation Form', 'project_name' => 'Salon Site', 'assignee' => 'Sooraj Yadav', 'qa_stage' => 'Queue']);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $titles = array_column($r->json('team.0.qa'), 'title');
        $this->assertSame(['Task creation Form'], $titles);
    }

    public function test_awaiting_review_status_and_title_matched_qa_review_do_not_repeat(): void
    {
        $u = User::factory()->create();
        $this->card(['title' => 'Move duplicated code', 'status' => 'Awaiting Review']);
        \App\Models\PmQaTaskReview::create(['task_id' => 'other-id', 'task_title' => 'Move duplicated code', 'project_name' => 'Salon Site', 'assignee' => 'Sooraj Yadav', 'qa_stage' => 'Queue']);

        $r = $this->actingAs($u)->getJson('/pm/api/checkin')->assertOk();
        $this->assertSame([], $r->json('team.0.risky'));
        $this->assertSame(['Move duplicated code'], array_column($r->json('team.0.qa'), 'title'));
    }

    public function test_page_route_renders(): void
    {
        $u = User::factory()->create();
        $this->actingAs($u)->get('/pm/checkin')->assertOk();
    }
}
