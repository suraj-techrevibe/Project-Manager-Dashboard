<?php

namespace Tests\Feature;

use App\Http\Controllers\PmMeetingTicketController;
use App\Models\PmCard;
use App\Models\PmPlanWorkspace;
use App\Models\User;
use App\Services\Pm\TaskmanduSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmPlanManagerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake();
        $this->actingAs(User::factory()->create());
    }

    private function doc(array $over = []): array
    {
        return [...PmWorkspaceDefaults::doc(), ...$over];
    }

    public function test_the_legacy_weekly_plan_page_redirects_to_the_single_plan_manager(): void
    {
        $this->get('/pm/weekly-plan')->assertRedirect('/pm/plan-manager');
        $this->getJson('/pm/api/weekly-plans')
            ->assertOk()
            ->assertHeader('Deprecation', 'true')
            ->assertHeader('Link', '</pm/plan-manager>; rel="successor-version"');
    }

    public function test_a_new_workspace_is_empty(): void
    {
        $this->getJson('/pm/api/plan-manager')->assertOk()->assertJsonPath('revision', 1)->assertJsonPath('doc.tasks', [])->assertJsonPath('doc.margin', 10);
    }

    public function test_saving_bumps_the_revision_and_a_stale_page_is_refused(): void
    {
        $doc = $this->doc(['margin' => 25]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk()->assertJsonPath('revision', 2);
        $this->assertSame(25, PmPlanWorkspace::current()->data['margin']);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertStatus(409);
        $this->assertSame(2, PmPlanWorkspace::current()->revision);
    }

    public function test_it_rejects_a_document_without_its_lists(): void
    {
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => ['margin' => 5]])->assertStatus(422);
    }

    public function test_send_creates_tasks_with_subtasks_and_skips_people_who_are_not_in_taskmandu(): void
    {
        $doc = $this->doc([
            'staff' => [['id' => 'c:9', 'employee_id' => null, 'name' => 'Helper', 'monthly' => 0, 'hpd' => 6, 'util' => 70]],
            'projects' => [['id' => 1, 'taskmandu_project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Shop'], ['id' => 2, 'taskmandu_project_id' => null, 'name' => 'Loose']],
            'tasks' => [
                ['id' => 10, 'pid' => 1, 'title' => 'Build checkout', 'desc' => 'Pay by card', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'High', 'st' => 'todo', 'doneOn' => '', 'subs' => [['id' => 11, 'phase' => 'Build', 'title' => 'Form', 'hrs' => 6, 'act' => ''], ['id' => 12, 'phase' => 'Test', 'title' => '', 'hrs' => 2, 'act' => '']]],
                ['id' => 20, 'pid' => 1, 'title' => 'Logo', 'desc' => '', 'who' => 'c:9', 'due' => '2026-12-10', 'pri' => 'Low', 'st' => 'todo', 'doneOn' => '', 'subs' => []],
                ['id' => 30, 'pid' => 2, 'title' => 'No link', 'desc' => '', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'Low', 'st' => 'todo', 'doneOn' => '', 'subs' => []],
            ],
        ]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();

        $sync = \Mockery::mock(TaskmanduSync::class); $sync->shouldReceive('run')->once();
        $sync->shouldReceive('listProjects')->once()->andReturn([]);
        $sync->shouldReceive('createProject')->once()->with('Loose', '')->andThrow(new \RuntimeException('no permission'));
        $sync->shouldReceive('refreshProject')->once()->with('aaaaaaaaaaaaaaaaaaaaaaaa');
        $publisher = \Mockery::mock(PmMeetingTicketController::class);
        $publisher->shouldReceive('publishTickets')->once()->withArgs(function (array $tickets, string $by, bool $update) {
            $t = $tickets[0];

            return count($tickets) === 1 && ! $update && $t['title'] === 'Build checkout' && $t['assignee_employee_id'] === 'EMP-001' && $t['estimate_hours'] == 8.0
                && $t['project_id'] === 'aaaaaaaaaaaaaaaaaaaaaaaa' && $t['project_confirmed'] === true && $t['due_date'] === '2026-12-10'
                && array_column($t['subtasks'], 'title') === ['Build: Form', 'Test: Test'];
        })->andReturn(['results' => [['index' => 0, 'ok' => true, 'task_id' => 'tm1', 'action' => 'created']]]);
        $this->app->instance(TaskmanduSync::class, $sync);
        $this->app->instance(PmMeetingTicketController::class, $publisher);

        $res = $this->postJson('/pm/api/plan-manager/send', ['task_ids' => [10, 20, 30]])->assertOk();
        $byId = collect($res->json('results'))->keyBy('task_id');
        $this->assertTrue($byId[10]['ok']);
        $this->assertStringContainsString('not in Taskmandu', $byId[20]['error']);
        $this->assertStringContainsString('Could not create the project "Loose"', $byId[30]['error']);
        $tasks = collect($res->json('doc.tasks'))->keyBy('id');
        $this->assertSame('tm1', $tasks[10]['tmid']);
        $this->assertArrayNotHasKey('tmid', $tasks[20]);
    }

    public function test_deleting_in_the_plan_manager_deletes_in_taskmandu_but_never_a_task_still_in_the_plan(): void
    {
        $doc = $this->doc([
            'projects' => [['id' => 1, 'taskmandu_project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Shop']],
            'tasks' => [['id' => 10, 'pid' => 1, 'title' => 'Kept', 'tmid' => 'tmKEEP', 'desc' => '', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'Low', 'st' => 'todo', 'doneOn' => '', 'subs' => []]],
        ]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();

        $sync = \Mockery::mock(TaskmanduSync::class);
        $sync->shouldReceive('deletePushedTask')->once()->with('tmGONE', 'aaaaaaaaaaaaaaaaaaaaaaaa');
        $sync->shouldReceive('deletePushedTask')->once()->with('tmMISSING', null)->andThrow(new \RuntimeException('Taskmandu failed (404)'));
        $sync->shouldReceive('run')->once();
        $this->app->instance(TaskmanduSync::class, $sync);

        $res = $this->postJson('/pm/api/plan-manager/delete-tasks', ['items' => [
            ['tmid' => 'tmGONE', 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa'],
            ['tmid' => 'tmKEEP', 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa'],
            ['tmid' => 'tmMISSING', 'project_id' => null],
        ]])->assertOk();
        $by = collect($res->json('results'))->keyBy('tmid');
        $this->assertTrue($by['tmGONE']['ok']);
        $this->assertFalse($by['tmKEEP']['ok']);
        $this->assertTrue($by['tmMISSING']['ok']);
    }

    public function test_send_creates_a_missing_project_in_taskmandu_then_sends_its_tasks(): void
    {
        $doc = $this->doc([
            'projects' => [['id' => 2, 'taskmandu_project_id' => null, 'name' => 'Loose', 'sum' => '']],
            'tasks' => [['id' => 30, 'pid' => 2, 'title' => 'First task', 'desc' => '', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'Low', 'st' => 'todo', 'doneOn' => '', 'subs' => []]],
        ]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();
        $sync = \Mockery::mock(TaskmanduSync::class); $sync->shouldReceive('run')->once();
        $sync->shouldReceive('listProjects')->once()->andReturn([['_id' => 'zzzz', 'name' => 'Other']]);
        $sync->shouldReceive('createProject')->once()->with('Loose', '')->andReturn('bbbbbbbbbbbbbbbbbbbbbbbb');
        $sync->shouldReceive('refreshProject')->once()->with('bbbbbbbbbbbbbbbbbbbbbbbb');
        $publisher = \Mockery::mock(PmMeetingTicketController::class);
        $publisher->shouldReceive('publishTickets')->once()->withArgs(fn (array $t) => $t[0]['project_id'] === 'bbbbbbbbbbbbbbbbbbbbbbbb')->andReturn(['results' => [['index' => 0, 'ok' => true, 'task_id' => 'tm9', 'action' => 'created']]]);
        $this->app->instance(TaskmanduSync::class, $sync);
        $this->app->instance(PmMeetingTicketController::class, $publisher);

        $res = $this->postJson('/pm/api/plan-manager/send', ['task_ids' => [30]])->assertOk();
        $this->assertTrue($res->json('results.0.ok'));
        $this->assertSame('bbbbbbbbbbbbbbbbbbbbbbbb', $res->json('doc.projects.0.taskmandu_project_id'));
    }

    public function test_a_task_that_already_exists_in_taskmandu_is_linked_not_created_again(): void
    {
        $doc = $this->doc([
            'projects' => [['id' => 1, 'taskmandu_project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Shop']],
            'tasks' => [['id' => 10, 'pid' => 1, 'title' => 'Build  checkout', 'desc' => '', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'High', 'st' => 'todo', 'doneOn' => '', 'subs' => []]],
        ]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();
        PmCard::create(['title' => 'Build Checkout', 'task_id' => 'tmX', 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'status' => 'Completed', 'external_id' => 'ex1']);

        $this->getJson('/pm/api/plan-manager')->assertOk()->assertJsonPath('matches.10.task_id', 'tmX')->assertJsonPath('matches.10.status', 'Completed');

        $sync = \Mockery::mock(TaskmanduSync::class); $sync->shouldReceive('run')->once();
        $publisher = \Mockery::mock(PmMeetingTicketController::class); $publisher->shouldNotReceive('publishTickets');
        $this->app->instance(TaskmanduSync::class, $sync);
        $this->app->instance(PmMeetingTicketController::class, $publisher);

        $res = $this->postJson('/pm/api/plan-manager/send', ['task_ids' => [10]])->assertOk();
        $this->assertSame('linked', $res->json('results.0.action'));
        $this->assertSame('tmX', collect($res->json('doc.tasks'))->firstWhere('id', 10)['tmid']);
    }

    public function test_live_status_comes_from_the_synced_taskmandu_task(): void
    {
        $doc = $this->doc(['tasks' => [['id' => 10, 'pid' => 1, 'title' => 'A', 'who' => 'EMP-001', 'due' => '2026-12-10', 'pri' => 'Low', 'st' => 'todo', 'doneOn' => '', 'subs' => [], 'tmid' => 'tm1']]]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();
        PmCard::create(['title' => 'A', 'task_id' => 'tm1', 'status' => 'In Progress', 'external_id' => 'x1']);
        $this->getJson('/pm/api/plan-manager')->assertJsonPath('live.tm1.status', 'In Progress');
    }

    public function test_external_lists_open_taskmandu_tasks_only(): void
    {
        PmCard::create(['title' => 'Open job', 'task_id' => 't1', 'project_id' => 'p1', 'assignee' => 'Ashim', 'status' => 'In Progress', 'due_at' => '2027-01-05', 'estimated_hours' => 4, 'external_id' => 'e1']);
        PmCard::create(['title' => 'Finished', 'task_id' => 't2', 'project_id' => 'p1', 'assignee' => 'Ashim', 'status' => 'Completed', 'external_id' => 'e2']);
        $cards = $this->getJson('/pm/api/plan-manager/external')->assertOk()->json('cards');
        $this->assertCount(1, $cards);
        $this->assertEquals(4, $cards[0]['hours']);
    }

    public function test_imported_tasks_are_never_sent_back(): void
    {
        $this->mock(TaskmanduSync::class)->shouldReceive('run')->never();
        $doc = $this->doc(['projects' => [['id' => 1, 'taskmandu_project_id' => 'p1', 'name' => 'A', 'to' => '', 'sum' => '', 'terms' => '', 'budget' => 0, 'svc' => '', 'rev' => 0, 'exp' => 0, 'month' => '', 'days' => 0]],
            'tasks' => [['id' => 2, 'pid' => 1, 'title' => 'Open job', 'desc' => '', 'who' => 'e1', 'due' => '2027-01-05', 'pri' => 'Medium', 'st' => 'todo', 'doneOn' => '', 'imported' => true, 'tmid' => 't1', 'subs' => []]]]);
        $this->putJson('/pm/api/plan-manager', ['revision' => 1, 'doc' => $doc])->assertOk();
        $r = $this->postJson('/pm/api/plan-manager/send', ['task_ids' => [2], 'update' => true])->assertOk();
        $this->assertFalse($r->json('results.0.ok'));
    }
}

class PmWorkspaceDefaults
{
    public static function doc(): array
    {
        return PmPlanWorkspace::blank();
    }

}
