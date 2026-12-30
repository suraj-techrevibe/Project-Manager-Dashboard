<?php

namespace Tests\Feature;

use App\Models\PmBusiness;
use App\Models\PmCard;
use App\Models\PmSubtask;
use App\Models\PmQaIssue;
use App\Models\PmQaTaskReview;
use App\Models\PmQaWebsite;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** QA Center tab: per-business QA codes, the Queue -> Testing -> Failed/Passed pipeline, checklists and screenshots. */
class PmQaCenterTest extends TestCase
{
    use RefreshDatabase;

    private function site(User $user, string $business, string $name, array $extra = []): PmQaWebsite
    {
        PmBusiness::firstOrCreate(['name' => $business], ['slug' => str($business)->slug()->toString()]);

        return PmQaWebsite::create($extra + [
            'created_by' => $user->id, 'business' => $business, 'name' => $name,
            'url' => 'https://'.str($name)->slug().'.example.com', 'website_type' => 'Business website', 'frequency' => 'Manual',
        ]);
    }

    private function newItem(User $user, string $site, array $extra = [])
    {
        return $this->actingAs($user)->postJson('/pm/api/qa-center/items', $extra + ['title' => 'Check checkout', 'site' => $site]);
    }

    private function review(array $extra = []): PmQaTaskReview
    {
        return PmQaTaskReview::create($extra + [
            'external_id' => 'task:'.uniqid(), 'task_id' => uniqid('t'), 'task_title' => 'Fix booking calendar',
            'task_status' => 'In Review', 'trigger_status' => 'In Review', 'qa_in_trigger' => true, 'triggered_at' => now(),
        ]);
    }

    public function test_qa_codes_count_up_separately_for_each_business(): void
    {
        $user = User::factory()->create();
        $this->site($user, 'RB Hair & Beauty', 'Salon');
        $this->site($user, 'EventTickets', 'Tickets');

        $this->newItem($user, 'Salon')->assertCreated()->assertJsonPath('item.code', 'RHB-QA1');
        $this->newItem($user, 'Salon')->assertCreated()->assertJsonPath('item.code', 'RHB-QA2');
        // A different business starts its own sequence and never shares numbers with the first.
        $this->newItem($user, 'Tickets')->assertCreated()->assertJsonPath('item.code', 'EVE-QA1');

        // Taskmandu task reviews draw from the same per-business counter as site checks.
        $review = $this->review(['business' => 'RB Hair & Beauty']);
        $this->assertSame('RHB-QA3', $review->fresh()->qa_code);
    }

    public function test_a_code_is_never_reused_after_an_item_is_deleted(): void
    {
        $user = User::factory()->create();
        $this->site($user, 'EventTickets', 'Tickets');

        $first = $this->newItem($user, 'Tickets')->json('item');
        $this->actingAs($user)->deleteJson('/pm/api/qa-center/items/issue/'.$first['id'])->assertOk();

        $this->newItem($user, 'Tickets')->assertJsonPath('item.code', 'EVE-QA2');
    }

    public function test_new_item_has_url_default_checks_and_starts_in_the_queue(): void
    {
        $user = User::factory()->create();
        $this->site($user, 'EventTickets', 'Tickets', ['url' => 'https://tickets.example.com']);

        $this->newItem($user, 'Tickets', ['url' => 'tickets.example.com/checkout'])
            ->assertCreated()
            ->assertJsonPath('item.stage', 'Queue')
            ->assertJsonPath('item.source', 'Site check')
            ->assertJsonPath('item.url', 'https://tickets.example.com/checkout')
            ->assertJsonPath('item.business', 'EventTickets')
            ->assertJsonCount(2, 'item.checks');

        // No URL given: falls back to the registered site's address.
        $this->newItem($user, 'Tickets')->assertJsonPath('item.url', 'https://tickets.example.com');
    }

    public function test_page_url_is_required_when_the_site_is_not_registered(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/pm/api/qa-center/items', ['title' => 'Check footer', 'business' => 'Acme', 'site' => 'Old site'])
            ->assertStatus(422)
            ->assertJsonPath('message', 'Enter the page URL so the developer can open it.');

        $this->actingAs($user)->postJson('/pm/api/qa-center/items', ['title' => 'Check footer', 'business' => 'Acme', 'site' => 'Old site', 'url' => 'old.example.com'])
            ->assertCreated()
            ->assertJsonPath('item.source', 'Client report');
    }

    public function test_pipeline_rules_for_a_site_check(): void
    {
        $user = User::factory()->create();
        $this->site($user, 'EventTickets', 'Tickets');
        $item = $this->newItem($user, 'Tickets', ['checks' => ['Cart total', 'Coupon applies']])->json('item');
        $url = '/pm/api/qa-center/items/issue/'.$item['id'];
        [$first, $second] = collect($item['checks'])->pluck('id')->all();

        // Can't pass with unticked checks.
        $this->actingAs($user)->patchJson($url, ['stage' => 'Passed'])
            ->assertStatus(422)->assertJsonPath('message', 'Complete every checklist item before passing.');
        // Can't fail without saying why.
        $this->patchJson($url, ['stage' => 'Failed'])
            ->assertStatus(422)->assertJsonPath('message', 'Add a failure note so the developer knows what to fix.');

        // Ticking the first check starts testing.
        $this->patchJson($url.'/checks/'.$first, ['is_done' => true])->assertOk()->assertJsonPath('item.stage', 'Testing');

        $this->patchJson($url, ['stage' => 'Failed', 'fail_note' => 'Total shows $0'])
            ->assertOk()->assertJsonPath('item.stage', 'Failed')->assertJsonPath('item.fail_note', 'Total shows $0');
        $this->assertSame('Failed', PmQaIssue::find($item['id'])->status); // older screens still see a sensible status

        // Back to the queue after a fix: ticks reset for a fresh test, the old note is cleared.
        $this->patchJson($url, ['stage' => 'Queue'])->assertOk()
            ->assertJsonPath('item.stage', 'Queue')->assertJsonPath('item.fail_note', null)
            ->assertJsonPath('item.checks.0.is_done', false);
        $this->assertSame('Ready for Retest', PmQaIssue::find($item['id'])->status);

        $this->patchJson($url.'/checks/'.$first, ['is_done' => true])->assertOk();
        $this->patchJson($url.'/checks/'.$second, ['is_done' => true])->assertOk();
        $this->patchJson($url, ['stage' => 'Passed'])->assertOk()->assertJsonPath('item.stage', 'Passed');
        $this->assertSame('Passed', PmQaIssue::find($item['id'])->status);

        // A passed item is locked until it is reopened.
        $this->patchJson($url.'/checks/'.$first, ['is_done' => false])->assertStatus(422);
        $this->patchJson($url, ['stage' => 'Failed', 'fail_note' => 'x'])->assertStatus(422);
        $this->patchJson($url, ['stage' => 'Queue'])->assertOk();
    }

    public function test_cannot_pass_an_item_that_has_no_checks(): void
    {
        $user = User::factory()->create();
        $issue = PmQaIssue::create(['created_by' => $user->id, 'title' => 'Legacy finding', 'severity' => 'Low', 'status' => 'Draft', 'business' => 'EventTickets']);

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/issue/'.$issue->id, ['stage' => 'Passed'])
            ->assertStatus(422)->assertJsonPath('message', 'Add at least one check before passing.');

        $this->postJson('/pm/api/qa-center/items/issue/'.$issue->id.'/checks', ['labels' => ['Works on desktop', 'Works on mobile']])
            ->assertCreated()->assertJsonCount(2, 'item.checks');
    }

    public function test_taskmandu_review_gets_a_code_default_checks_and_keeps_the_legacy_result_in_sync(): void
    {
        $user = User::factory()->create();
        // Passing a Taskmandu task also completes it in Taskmandu (set up before any request is made).
        $this->mockTaskmandu()->shouldReceive('patch')->once()->with(\Mockery::any(), ['status' => 'Completed'])->andReturn([]);
        $this->site($user, 'RB Hair & Beauty', 'Salon', ['project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Salon Project']);
        $review = $this->review(['business' => 'RB Hair & Beauty', 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Salon Project', 'assignee' => 'Ravi']);

        $item = collect($this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk()->json('items'))->firstWhere('key', 'task:'.$review->id);
        $this->assertSame('RHB-QA1', $item['code']);
        $this->assertSame('Taskmandu', $item['source']);
        $this->assertSame('Salon', $item['site']); // the Taskmandu project maps to the registered site
        $this->assertTrue($item['editable']);
        $this->assertCount(3, $item['checks']);

        $url = '/pm/api/qa-center/items/task/'.$review->id;
        $this->patchJson($url, ['title' => 'Renamed', 'assignee' => 'Ravi', 'url' => 'shop.example.com/cart'])
            ->assertOk()->assertJsonPath('item.title', 'Renamed')->assertJsonPath('item.assignee', 'Ravi')->assertJsonPath('item.url', 'https://shop.example.com/cart');
        // The edit lives beside the synced Taskmandu fields, which stay as they were; clearing the assignee restores Ravi.
        $this->assertSame('Fix booking calendar', $review->fresh()->task_title);
        $this->patchJson($url, ['assignee' => ''])->assertOk()->assertJsonPath('item.assignee', 'Ravi');
        foreach ($item['checks'] as $check) {
            $this->patchJson($url.'/checks/'.$check['id'], ['is_done' => true])->assertOk();
        }
        $this->patchJson($url, ['stage' => 'Passed'])->assertOk()->assertJsonPath('item.stage', 'Passed');

        $review->refresh();
        $this->assertSame('Passed', $review->qa_status);
        $this->assertSame('Pass', $review->last_result);
        $this->assertSame($user->id, $review->tested_by);
        $this->assertSame(1, $review->cycle);
        $this->assertSame(['Pass'], $review->events->pluck('result')->all());

        // Reopening starts a new QA round with unticked checks.
        $this->patchJson($url, ['stage' => 'Queue'])->assertOk()->assertJsonPath('item.checks.0.is_done', false);
        $review->refresh();
        $this->assertSame(2, $review->cycle);
        $this->assertSame('Awaiting QA', $review->qa_status);
        $this->assertNull($review->last_result);

        $this->deleteJson($url)->assertStatus(422); // can't delete a mirror of a real task
    }

    public function test_older_screens_that_change_status_keep_the_stage_in_step(): void
    {
        $user = User::factory()->create();
        $issue = PmQaIssue::create(['created_by' => $user->id, 'title' => 'F', 'severity' => 'Low', 'status' => 'Draft', 'business' => 'Acme']);
        $this->assertSame('Queue', $issue->qa_stage);
        $this->assertSame('ACM-QA1', $issue->qa_code);

        $issue->update(['status' => 'Fixing']);
        $this->assertSame('Failed', $issue->fresh()->qa_stage);
        $issue->update(['status' => 'Passed']);
        $this->assertSame('Passed', $issue->fresh()->qa_stage);

        $review = $this->review(['business' => 'Acme']);
        $review->update(['qa_status' => 'Failed']);
        $this->assertSame('Failed', $review->fresh()->qa_stage);
    }

    public function test_other_users_cannot_touch_my_site_checks(): void
    {
        $mine = User::factory()->create();
        $other = User::factory()->create();
        $this->site($mine, 'EventTickets', 'Tickets');
        $id = $this->newItem($mine, 'Tickets')->json('item.id');

        $this->actingAs($other)->patchJson('/pm/api/qa-center/items/issue/'.$id, ['remarks' => 'hi'])->assertNotFound();
        $this->deleteJson('/pm/api/qa-center/items/issue/'.$id)->assertNotFound();
        $this->getJson('/pm/api/qa-center')->assertOk()->assertJsonCount(0, 'items');
    }

    public function test_remarks_and_assignee_can_be_edited_and_screenshots_uploaded(): void
    {
        Storage::fake('public');
        $user = User::factory()->create();
        $this->site($user, 'EventTickets', 'Tickets');
        $item = $this->newItem($user, 'Tickets')->json('item');
        $url = '/pm/api/qa-center/items/issue/'.$item['id'];

        $this->actingAs($user)->patchJson($url, ['remarks' => 'Waiting on Stripe keys', 'assignee' => 'Maya'])
            ->assertOk()->assertJsonPath('item.remarks', 'Waiting on Stripe keys')->assertJsonPath('item.assignee', 'Maya');

        $shot = $this->post($url.'/screenshots', ['file' => UploadedFile::fake()->image('shot.png')], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonCount(1, 'item.screenshots')->json('item.screenshots.0');
        Storage::disk('public')->assertExists($shot['path']);

        $this->deleteJson($url.'/screenshots/'.$shot['id'])->assertOk()->assertJsonCount(0, 'item.screenshots');
        Storage::disk('public')->assertMissing($shot['path']);
    }

    public function test_backfill_numbers_existing_records_in_creation_order_per_business(): void
    {
        $user = User::factory()->create();
        $row = fn (string $title, ?string $business, string $status, string $created) => DB::table('pm_qa_issues')->insertGetId([
            'created_by' => $user->id, 'record_type' => 'Ad-hoc', 'business' => $business, 'title' => $title,
            'severity' => 'Medium', 'status' => $status, 'description' => 'It broke', 'created_at' => $created, 'updated_at' => $created,
        ]);
        $a = $row('Old salon', 'RB Hair & Beauty', 'Reported', '2026-01-01 10:00:00');
        $b = $row('Ticket bug', 'EventTickets', 'Passed', '2026-01-02 10:00:00');
        $c = $row('Newer salon', 'RB Hair & Beauty', 'Draft', '2026-01-03 10:00:00');
        $d = $row('Mystery', null, 'Draft', '2026-01-04 10:00:00');

        (require base_path('database/migrations/2026_11_24_000001_backfill_qa_center_codes_and_stages.php'))->up();

        $get = fn ($id) => DB::table('pm_qa_issues')->find($id);
        $this->assertSame('RHB-QA1', $get($a)->qa_code);
        $this->assertSame('Failed', $get($a)->qa_stage);
        $this->assertSame('It broke', $get($a)->qa_fail_note);
        $this->assertSame('EVE-QA1', $get($b)->qa_code);
        $this->assertSame('Passed', $get($b)->qa_stage);
        $this->assertSame('RHB-QA2', $get($c)->qa_code);
        $this->assertSame('GEN-QA1', $get($d)->qa_code);

        // The counters continue where the backfill stopped, and running it again changes nothing.
        (require base_path('database/migrations/2026_11_24_000001_backfill_qa_center_codes_and_stages.php'))->up();
        $this->assertSame('RHB-QA1', $get($a)->qa_code);
        $next = PmQaIssue::create(['created_by' => $user->id, 'title' => 'New', 'severity' => 'Low', 'status' => 'Draft', 'business' => 'RB Hair & Beauty']);
        $this->assertSame('RHB-QA3', $next->qa_code);
    }

    public function test_qa_center_tab_page_loads(): void
    {
        $this->withoutVite()->actingAs(User::factory()->create())->get('/pm/qa')
            ->assertOk()->assertInertia(fn ($page) => $page->component('Pm/App')->where('page', 'qa'));
    }

    public function test_business_list_includes_businesses_used_by_sites_even_without_an_operations_record(): void
    {
        $user = User::factory()->create();
        PmQaWebsite::create(['created_by' => $user->id, 'business' => 'Tec.com', 'name' => 'Tec', 'url' => 'https://tec.com', 'website_type' => 'Business website', 'frequency' => 'Manual']);

        $this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk()->assertJsonPath('businesses', ['Tec.com']);
    }

    public function test_report_snapshot_is_built_from_qa_center_items_and_can_be_edited(): void
    {
        $user = User::factory()->create();
        $this->site($user, 'RB Hair & Beauty', 'Salon');
        $key = $this->newItem($user, 'Salon', ['url' => 'https://salon.example.com/checkout'])->json('item.key');

        $res = $this->actingAs($user)->postJson('/pm/api/qa-center/reports', [
            'business' => 'RB Hair & Beauty', 'report_date' => '2026-11-24', 'summary' => 'One item.', 'item_keys' => [$key],
        ])->assertCreated()->assertJsonPath('report.findings.0.code', 'RHB-QA1')->assertJsonPath('report.findings.0.stage', 'Queue');
        $id = $res->json('report.id');

        $findings = $res->json('report.findings');
        $findings[0]['fail_note'] = 'Edited in snapshot';
        $this->actingAs($user)->patchJson('/pm/api/qa-center/reports/'.$id, ['summary' => 'Changed', 'findings' => $findings])
            ->assertOk()->assertJsonPath('report.findings.0.fail_note', 'Edited in snapshot');

        // The live item is not touched by snapshot edits.
        $this->assertNull(PmQaIssue::first()->qa_fail_note);
        $this->actingAs(User::factory()->create())->patchJson('/pm/api/qa-center/reports/'.$id, ['findings' => []])->assertNotFound();
    }

    public function test_taskmandu_projects_import_as_businesses_and_subtasks_become_checks(): void
    {
        $user = User::factory()->create();
        PmCard::create(['external_id' => 'p1', 'title' => 'Calendar', 'status' => 'In Review', 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Maison Eclat', 'task_id' => 't1']);
        $review = $this->review(['project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Maison Eclat', 'task_id' => 't1', 'assignee' => 'Ravi, Mia']);
        foreach (['Header fix', 'Footer fix'] as $i => $t) {
            PmSubtask::create(['external_id' => 'x'.$i, 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Maison Eclat', 'task_id' => 't1', 'subtask_id' => 's'.$i, 'parent_title' => 'Calendar', 'title' => $t]);
        }

        $this->actingAs($user);
        $this->assertSame(['created' => 1, 'linked' => 1, 'total' => 1], app(\App\Services\Pm\QaCenterService::class)->importProjects());
        $this->assertSame(['created' => 0, 'linked' => 0, 'total' => 1], app(\App\Services\Pm\QaCenterService::class)->importProjects());
        $this->assertSame('Maison Eclat', $review->fresh()->business);

        $url = '/pm/api/qa-center/items/task/'.$review->id;
        $this->postJson($url.'/subtasks')->assertOk()->assertJsonCount(5, 'item.checks');
        $this->postJson($url.'/subtasks')->assertOk()->assertJsonCount(5, 'item.checks'); // no duplicates

        $payload = $this->getJson('/pm/api/qa-center')->assertOk();
        $this->assertContains('Maison Eclat', $payload->json('businesses'));
        $this->assertEqualsCanonicalizing(['Ravi', 'Mia'], $payload->json('members'));

        $check = $this->getJson('/pm/api/qa-center')->json('items.0.checks.0.id');
        $this->patchJson($url.'/checks/'.$check, ['label' => 'Renamed check'])->assertOk();
        $this->assertSame('Renamed check', \App\Models\PmQaCheck::find($check)->label);
    }

    public function test_projects_and_subtasks_import_automatically_when_the_tab_loads(): void
    {
        $user = User::factory()->create();
        PmCard::create(['external_id' => 'p9', 'title' => 'Cart', 'status' => 'In Review', 'project_id' => 'bbbbbbbbbbbbbbbbbbbbbbbb', 'project_name' => 'Tec.com', 'task_id' => 't9']);
        $review = $this->review(['project_id' => 'bbbbbbbbbbbbbbbbbbbbbbbb', 'project_name' => 'Tec.com', 'task_id' => 't9']);
        PmSubtask::create(['external_id' => 'y1', 'project_id' => 'bbbbbbbbbbbbbbbbbbbbbbbb', 'project_name' => 'Tec.com', 'task_id' => 't9', 'subtask_id' => 's1', 'parent_title' => 'Cart', 'title' => 'Coupon field']);

        $res = $this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk();
        $this->assertContains('Tec.com', $res->json('businesses'));
        $item = collect($res->json('items'))->firstWhere('key', 'task:'.$review->id);
        $this->assertSame('Tec.com', $item['business']);
        $this->assertContains('Coupon field', collect($item['checks'])->pluck('label')->all());

        // A check removed afterwards stays removed on the next load.
        $id = collect($item['checks'])->firstWhere('label', 'Coupon field')['id'];
        $this->deleteJson('/pm/api/qa-center/items/task/'.$review->id.'/checks/'.$id)->assertOk();
        $again = collect($this->getJson('/pm/api/qa-center')->json('items'))->firstWhere('key', 'task:'.$review->id);
        $this->assertNotContains('Coupon field', collect($again['checks'])->pluck('label')->all());
    }

    public function test_task_checklist_follows_taskmandu_subtasks_and_writes_back_through_the_api(): void
    {
        $user = User::factory()->create();
        $review = $this->review(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd', 'project_name' => 'Tec.com']);
        $project = ['data' => ['tasks' => [['_id' => 'dddddddddddddddddddddddd', 'title' => 'Fix booking calendar', 'status' => 'Completed',
            'comments' => [['_id' => 'c1', 'text' => 'Please retest', 'authorName' => 'Ravi', 'createdAt' => '2026-11-24T01:00:00Z']],
            'subTasks' => [['_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'title' => 'Header fix', 'status' => 'Completed', 'comments' => [['_id' => 'c2', 'text' => 'Done on staging', 'authorName' => 'Mia', 'createdAt' => '2026-11-24T02:00:00Z']]]]]]]];

        $client = \Mockery::mock(\App\Services\Pm\TaskmanduClient::class);
        $client->shouldReceive('configured')->andReturn(false);
        $renamed = $project;
        $renamed['data']['tasks'][0]['subTasks'][0]['title'] = 'Header and nav fix';
        $gone = ['data' => ['tasks' => [['_id' => 'dddddddddddddddddddddddd', 'title' => 'Fix booking calendar', 'subTasks' => []]]]];
        // Taskmandu is read after each action: first as loaded, then after the rename, then after the delete.
        $client->shouldReceive('get')->with('/projects/cccccccccccccccccccccccc')->andReturn($project, $project, $renamed, $gone);
        $client->shouldReceive('post')->once()->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd/subtasks/aaaaaaaaaaaaaaaaaaaaaaaa/comments', ['text' => 'Retested OK'])->andReturn([]);
        $client->shouldReceive('patch')->once()->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd/subtasks/aaaaaaaaaaaaaaaaaaaaaaaa', ['title' => 'Header and nav fix'])->andReturn([]);
        $client->shouldReceive('delete')->once()->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd/subtasks/aaaaaaaaaaaaaaaaaaaaaaaa')->andReturn([]);
        $this->app->instance(\App\Services\Pm\TaskmanduClient::class, $client);
        // Each write (comment, rename, delete) also refreshes the app's copy of the project.
        $this->mock(\App\Services\Pm\TaskmanduSync::class)->shouldReceive('refreshProject')->times(3)->with('cccccccccccccccccccccccc');
        $base = '/pm/api/qa-center/tasks/'.$review->id.'/taskmandu';

        $res = $this->actingAs($user)->getJson($base)->assertOk();
        $res->assertJsonPath('subtasks.0.comments.0.text', 'Done on staging')->assertJsonPath('task.comments.0.author', 'Ravi');
        $labels = collect($res->json('item.checks'))->pluck('label')->all();
        $this->assertContains('Header fix', $labels);
        $this->assertNotNull(collect($res->json('item.checks'))->firstWhere('label', 'Header fix')['subtask_id']);

        $this->postJson($base.'/comments', ['text' => 'Retested OK', 'subtask_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa'])->assertOk();
        $this->patchJson($base.'/subtasks/aaaaaaaaaaaaaaaaaaaaaaaa', ['title' => 'Header and nav fix'])->assertOk();
        $this->assertSame('Header and nav fix', \App\Models\PmQaCheck::where('subtask_id', 'aaaaaaaaaaaaaaaaaaaaaaaa')->value('label'));

        // Deleting the check's subtask removes it in Taskmandu and here.
        $this->deleteJson($base.'/subtasks/aaaaaaaaaaaaaaaaaaaaaaaa')->assertOk();
        $this->assertSame(0, \App\Models\PmQaCheck::where('subtask_id', 'aaaaaaaaaaaaaaaaaaaaaaaa')->count());
    }

    public function test_project_import_works_when_the_name_is_already_used_by_a_site_and_never_breaks_the_tab(): void
    {
        $user = User::factory()->create();
        PmQaWebsite::create(['created_by' => $user->id, 'business' => 'Tec.com', 'name' => 'Tec', 'url' => 'https://tec.com', 'website_type' => 'Business website', 'frequency' => 'Manual']);
        PmCard::create(['external_id' => 'p5', 'title' => 'X', 'status' => 'todo', 'project_id' => 'eeeeeeeeeeeeeeeeeeeeeeee', 'project_name' => 'Tec.com', 'task_id' => 't5']);

        $res = $this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk();
        $this->assertSame(['Tec.com'], $res->json('businesses'));
        $this->assertSame(1, PmBusiness::where('name', 'Tec.com')->count());
    }

    // ------------------------------------------------------------ Awaiting review only

    private function mockTaskmandu(bool $configured = false): \Mockery\MockInterface
    {
        $client = \Mockery::mock(\App\Services\Pm\TaskmanduClient::class);
        $client->shouldReceive('configured')->andReturn($configured);
        $this->app->instance(\App\Services\Pm\TaskmanduClient::class, $client);

        return $client;
    }

    public function test_in_review_tasks_join_the_queue_and_appear_without_waiting_for_a_sync(): void
    {
        $this->mockTaskmandu(false);
        $inbox = app(\App\Services\Pm\TaskQaInboxService::class);
        $card = fn (string $id, string $status) => PmCard::create(['external_id' => 'task:'.$id, 'title' => 'T '.$id, 'status' => $status, 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Salon', 'task_id' => $id]);

        // Synced before anyone observed it, as with tasks that were already In Review when this shipped.
        $card('r1', 'In Review');
        $card('r2', 'in review');
        $card('r3', 'In Progress');
        $this->assertSame(0, PmQaTaskReview::count());

        $this->assertSame(2, $inbox->backfill());
        $this->assertSame(0, $inbox->backfill(), 'running it again changes nothing');
        $this->assertEqualsCanonicalizing(['task:r1', 'task:r2'], PmQaTaskReview::pluck('external_id')->all());
    }

    public function test_only_tasks_in_review_join_the_queue(): void
    {
        $inbox = app(\App\Services\Pm\TaskQaInboxService::class);
        $card = fn (string $id, string $status, array $extra = []) => PmCard::create($extra + ['external_id' => 'task:'.$id, 'title' => 'T '.$id, 'status' => $status, 'project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'project_name' => 'Salon', 'task_id' => $id]);

        foreach (['Completed', 'In Progress', 'Assigned'] as $i => $status) {
            $inbox->observe($card('n'.$i, $status));
        }
        $this->assertSame(0, PmQaTaskReview::count(), 'Completed and in-progress tasks are not QA work');

        $inbox->observe($card('a1', 'In Review'));
        $inbox->observe($card('a2', 'in_review')); // spelling and case do not matter
        $inbox->observe($card('a3', 'In Progress', ['tags' => ['urgent', 'Awaiting review']])); // trigger tag
        $this->assertSame(3, PmQaTaskReview::count());
        $this->assertSame(3, PmQaTaskReview::where('qa_in_trigger', true)->count());

        // Moving back out of In Review takes it off the queue (nothing has been tested yet).
        $a1 = PmCard::where('external_id', 'task:a1')->first();
        $a1->update(['status' => 'In Progress']);
        $inbox->observe($a1->fresh());
        $this->assertFalse(PmQaTaskReview::where('external_id', 'task:a1')->first()->qa_in_trigger);
        $this->assertSame(2, PmQaTaskReview::query()->inQaCenter()->count());

        // Coming back opens a new round.
        $a1->update(['status' => 'In Review']);
        $inbox->observe($a1->fresh());
        $review = PmQaTaskReview::where('external_id', 'task:a1')->first();
        $this->assertTrue($review->qa_in_trigger);
        $this->assertSame(2, (int) $review->cycle);
    }

    public function test_queue_only_shows_tasks_that_are_awaiting_review_or_already_in_qa_hands(): void
    {
        $user = User::factory()->create();
        $waiting = $this->review();
        $idle = $this->review(['task_status' => 'Completed', 'qa_in_trigger' => false]);
        $testing = $this->review(['task_status' => 'In Progress', 'qa_in_trigger' => false, 'qa_stage' => 'Testing', 'qa_status' => 'Awaiting QA']);
        $kept = $this->review(['task_status' => 'Completed', 'qa_in_trigger' => false, 'qa_keep' => true]);

        $keys = collect($this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk()->json('items'))->pluck('key')->all();
        $this->assertEqualsCanonicalizing(['task:'.$waiting->id, 'task:'.$testing->id, 'task:'.$kept->id], $keys);
        $this->assertNotContains('task:'.$idle->id, $keys);
    }

    // ------------------------------------------------------------ Pass completes the task in Taskmandu

    private function readyToPass(array $extra = []): PmQaTaskReview
    {
        $review = $this->review($extra);
        \App\Models\PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->update(['is_done' => true]);

        return $review;
    }

    public function test_passing_a_project_task_marks_it_completed_in_taskmandu(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('get')->andReturn(['data' => ['tasks' => []]]);
        $client->shouldReceive('patch')->once()->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd', ['status' => 'Completed'])->andReturn([]);
        $client->shouldReceive('post')->once()->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd/comments', \Mockery::on(fn ($b) => str_starts_with($b['text'], 'QA passed')))->andReturn([]);

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])
            ->assertOk()->assertJsonPath('item.stage', 'Passed');

        $fresh = $review->fresh();
        $this->assertSame('Passed', $fresh->qa_stage);
        $this->assertSame('Completed', $fresh->task_status);
        $this->assertFalse($fresh->qa_in_trigger);
    }

    public function test_passing_a_standalone_task_uses_the_task_status_endpoint(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => null, 'task_id' => 'eeeeeeeeeeeeeeeeeeeeeeee']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()->with('/tasks/eeeeeeeeeeeeeeeeeeeeeeee/status', ['status' => 'Completed'])->andReturn([]);
        $client->shouldReceive('get')->with('/tasks/eeeeeeeeeeeeeeeeeeeeeeee')->andReturn(['data' => ['_id' => 'eeeeeeeeeeeeeeeeeeeeeeee', 'comments' => []]]);
        $client->shouldReceive('post')->once()->with('/tasks/eeeeeeeeeeeeeeeeeeeeeeee/comments', \Mockery::on(fn ($b) => str_starts_with($b['text'], 'QA passed')))->andReturn([]);

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])->assertOk();
        $this->assertSame('Passed', $review->fresh()->qa_stage);
    }

    public function test_pass_changes_nothing_when_taskmandu_refuses(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()->andThrow(new \RuntimeException('Taskmandu said no (403).'));

        $res = $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])->assertStatus(422);
        $this->assertStringContainsString('nothing was changed', $res->json('message'));
        $this->assertSame('Queue', $review->fresh()->qa_stage ?: 'Queue');
        $this->assertSame('In Review', $review->fresh()->task_status);
    }

    public function test_pass_submits_an_unsubmitted_task_before_approving_it(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $base = '/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd';
        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])
            ->andThrow(new \RuntimeException('Taskmandu API error (403): A task becomes completed only after an Admin or Super Admin passes QA'));
        $client->shouldReceive('post')->once()->with($base.'/submit-review', [])->andReturn([]);
        $client->shouldReceive('patch')->once()->with($base.'/review', ['decision' => 'APPROVED', 'feedback' => 'QA passed in the QA Center.'])->andReturn([]);
        // The pass leaves a "QA passed: ..." remark on the task.
        $client->shouldReceive('get')->andReturn(['data' => ['tasks' => [['_id' => 'dddddddddddddddddddddddd', 'comments' => []]]]]);
        $client->shouldReceive('post')->once()->with($base.'/comments', \Mockery::on(fn ($b) => str_starts_with($b['text'], 'QA passed')))->andReturn([]);

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])->assertOk();
        $this->assertSame('Passed', $review->fresh()->qa_stage);
    }

    public function test_stuck_review_is_recorded_in_qa_and_commented_in_taskmandu(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $base = '/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd';
        $client = $this->mockTaskmandu();
        // The response is the whole project; the project status must not be mistaken for the task status.
        $client->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])->andReturn(['data' => [
            'status' => 'Active',
            'tasks' => [['_id' => 'dddddddddddddddddddddddd', 'status' => 'Completed', 'reviewStatus' => 'PENDING']],
        ]]);
        $client->shouldReceive('patch')->once()->with($base.'/review', \Mockery::any())
            ->andThrow(new \RuntimeException('Taskmandu API error (409): The task status is out of sync with its pending review'));
        $client->shouldReceive('post')->once()->with($base.'/comments', \Mockery::any())->andReturn([]);

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])->assertOk();
        $fresh = $review->fresh();
        $this->assertSame('Passed', $fresh->qa_stage);
        $this->assertSame('In Review', $fresh->task_status);
        $this->assertTrue($fresh->qa_in_trigger);
        $this->assertStringContainsString('Taskmandu was not updated', collect($fresh->qa_history)->last()['message']);
    }

    public function test_stuck_review_does_not_repeat_the_same_comment(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $base = '/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd';
        $client = $this->mockTaskmandu();
        // The response is the whole project; the project status must not be mistaken for the task status.
        $client->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])->andReturn(['data' => [
            'status' => 'Active',
            'tasks' => [['_id' => 'dddddddddddddddddddddddd', 'status' => 'Completed', 'reviewStatus' => 'PENDING']],
        ]]);
        $client->shouldReceive('patch')->once()->with($base.'/review', \Mockery::any())
            ->andThrow(new \RuntimeException('Taskmandu API error (409): The task status is out of sync with its pending review'));
        $client->shouldReceive('get')->andReturn(['data' => ['tasks' => [[
            '_id' => 'dddddddddddddddddddddddd',
            'comments' => [['text' => app(\App\Services\Pm\QaTaskmanduService::class)->passRemark($review)."\n(Task status was not updated: its pending review is stuck.)"]],
        ]]]]);
        $client->shouldReceive('post')->never();

        $this->actingAs($user)->patchJson('/pm/api/qa-center/items/task/'.$review->id, ['stage' => 'Passed'])->assertOk();
        $fresh = $review->fresh();
        $this->assertSame('Passed', $fresh->qa_stage);
        $this->assertSame('In Review', $fresh->task_status);
        $this->assertTrue($fresh->qa_in_trigger);
        $this->assertStringContainsString('Taskmandu was not updated', collect($fresh->qa_history)->last()['message']);
    }

    public function test_requeue_all_decided_resets_without_calling_taskmandu(): void
    {
        $user = User::factory()->create();
        $review = $this->readyToPass(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $review->update(['qa_stage' => 'Passed', 'qa_status' => 'Passed', 'last_result' => 'Pass']);
        $client = $this->mockTaskmandu();
        $client->shouldNotReceive('patch');
        $client->shouldNotReceive('post');

        $this->actingAs($user)->postJson('/pm/api/qa-center/requeue-decided')->assertOk()->assertJson(['count' => 1]);

        $fresh = $review->fresh();
        $this->assertSame('Queue', $fresh->qa_stage);
        $this->assertSame('Awaiting QA', $fresh->qa_status);
        $this->assertNull($fresh->last_result);
        $this->assertSame(1, (int) $fresh->cycle);
        $this->assertSame(0, \App\Models\PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->where('is_done', true)->count());
    }

    public function test_failing_task_sends_it_to_pending_and_next_review_opens_new_cycle(): void
    {
        $user = User::factory()->create();
        $projectId = 'cccccccccccccccccccccccc';
        $taskId = 'dddddddddddddddddddddddd';
        $review = $this->review(['project_id' => $projectId, 'task_id' => $taskId]);
        $url = '/pm/api/qa-center/items/task/'.$review->id;

        // Simulate a checklist item completed during this failed QA round.
        $firstCheck = \App\Models\PmQaCheck::query()
            ->where('item_type', 'task')
            ->where('item_id', $review->id)
            ->orderBy('sort')
            ->firstOrFail();
        $firstCheck->update(['is_done' => true]);

        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()
            ->with('/projects/'.$projectId.'/tasks/'.$taskId, ['status' => 'Assigned'])
            ->andReturn([]);
        // The fail note is posted as a comment, the only place a Taskmandu task shows it.
        $client->shouldReceive('post')->once()
            ->with('/projects/'.$projectId.'/tasks/'.$taskId.'/comments', ['text' => 'QA failed. Totals are wrong'])
            ->andReturn([]);

        // One action records the failure and sends the Taskmandu task back to Assigned.
        $this->actingAs($user)->patchJson($url, ['stage' => 'Failed', 'fail_note' => 'Totals are wrong'])
            ->assertOk()->assertJsonPath('item.stage', 'Failed');

        $failed = $review->fresh();
        $this->assertSame('Failed', $failed->qa_status);
        $this->assertSame('Failed', $failed->qa_stage);
        $this->assertSame('Assigned', $failed->task_status);
        $this->assertFalse($failed->qa_in_trigger);
        $this->assertTrue($failed->qa_keep);
        $this->assertSame(1, $failed->cycle, 'the current cycle remains recorded as failed until the task is resubmitted');
        $this->assertTrue($failed->events()->where('cycle', 1)->where('result', 'Fail')->exists());

        // Sync Pending and In Progress; neither should open a new QA cycle.
        $card = PmCard::create([
            'external_id' => $review->external_id, 'project_id' => $projectId,
            'project_name' => 'Salon', 'task_id' => $taskId,
            'title' => 'Fix booking calendar', 'status' => 'Pending',
            'tags' => ['Awaiting Review'],
        ]);
        $inbox = app(\App\Services\Pm\TaskQaInboxService::class);
        $inbox->observe($card);
        $card->update(['status' => 'In Progress']);
        $inbox->observe($card);
        $this->assertSame(1, $review->fresh()->cycle, 'a lingering Awaiting Review tag must not open QA while the task is being worked on');

        // When the developer submits it to In Review again, QA cycle 2 opens automatically.
        $card->update(['status' => 'In Review']);
        $inbox->observe($card);

        $returned = $review->fresh();
        $this->assertSame(2, $returned->cycle);
        $this->assertSame('Awaiting QA', $returned->qa_status);
        $this->assertSame('Queue', $returned->qa_stage);
        $this->assertTrue($returned->qa_in_trigger);
        $this->assertFalse($returned->qa_keep);
        $this->assertTrue(
            \App\Models\PmQaCheck::query()
                ->where('item_type', 'task')
                ->where('item_id', $review->id)
                ->where('is_done', true)
                ->doesntExist(),
            'a new QA cycle starts with a fresh, unticked checklist'
        );
        $this->assertTrue($returned->events()->where('cycle', 2)->where('result', 'Queued')->exists());
    }

    public function test_failed_task_can_be_corrected_directly_to_passed_and_taskmandu_completed(): void
    {
        $user = User::factory()->create();
        $projectId = 'cccccccccccccccccccccccc';
        $taskId = 'dddddddddddddddddddddddd';
        $review = $this->review(['project_id' => $projectId, 'task_id' => $taskId]);
        $url = '/pm/api/qa-center/items/task/'.$review->id;

        // Record the accidental failure first, then leave the existing checklist completed.
        $this->actingAs($user)->patchJson($url, [
            'stage' => 'Failed',
            'fail_note' => 'Marked failed by mistake',
        ])->assertOk()->assertJsonPath('item.stage', 'Failed');

        $checks = \App\Models\PmQaCheck::query()
            ->where('item_type', 'task')
            ->where('item_id', $review->id)
            ->get();
        foreach ($checks as $check) {
            $this->patchJson($url.'/checks/'.$check->id, ['is_done' => true])->assertOk();
        }

        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()
            ->with('/projects/'.$projectId.'/tasks/'.$taskId, ['status' => 'Assigned'])
            ->andReturn([]);
        $client->shouldReceive('patch')->once()
            ->with('/projects/'.$projectId.'/tasks/'.$taskId, ['status' => 'Completed'])
            ->andReturn([]);

        // Correct the result in place: no Pending status and no new QA cycle.
        $this->patchJson($url, ['stage' => 'Passed'])
            ->assertOk()->assertJsonPath('item.stage', 'Passed');

        $passed = $review->fresh();
        $this->assertSame('Passed', $passed->qa_status);
        $this->assertSame('Passed', $passed->qa_stage);
        $this->assertSame('Completed', $passed->task_status);
        $this->assertSame(1, $passed->cycle);
        $this->assertEqualsCanonicalizing(['Fail', 'Pass'], $passed->events()->pluck('result')->all());
    }

    public function test_failed_qa_is_not_saved_if_taskmandu_rejects_pending_status(): void
    {
        $user = User::factory()->create();
        $review = $this->review([
            'project_id' => 'cccccccccccccccccccccccc',
            'task_id' => 'dddddddddddddddddddddddd',
            'task_status' => 'In Review',
            'trigger_status' => 'In Review',
        ]);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('patch')->once()
            ->with('/projects/cccccccccccccccccccccccc/tasks/dddddddddddddddddddddddd', ['status' => 'Assigned'])
            ->andThrow(new \RuntimeException('Taskmandu said no (403).'));

        $url = '/pm/api/qa-center/items/task/'.$review->id;
        $this->actingAs($user)->patchJson($url, ['stage' => 'Failed', 'fail_note' => 'Totals are wrong'])->assertStatus(422);

        $unchanged = $review->fresh();
        $this->assertSame('Queue', $unchanged->qa_stage);
        $this->assertSame('Awaiting QA', $unchanged->qa_status);
        $this->assertSame('In Review', $unchanged->task_status);
        $this->assertTrue($unchanged->qa_in_trigger);
        $this->assertFalse($unchanged->qa_keep);
        $this->assertSame(1, $unchanged->events()->count(), 'the original queue event remains; no failed event is written');
    }

    // ------------------------------------------------------------ the "Taskmandu no longer has this task" bug

    public function test_task_is_found_in_the_project_list_when_the_single_project_call_omits_its_tasks(): void
    {
        $user = User::factory()->create();
        $review = $this->review(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('get')->with('/projects/cccccccccccccccccccccccc')->andReturn(['data' => ['_id' => 'cccccccccccccccccccccccc', 'tasks' => []]]);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([
            ['_id' => 'ffffffffffffffffffffffff', 'tasks' => []],
            ['_id' => 'cccccccccccccccccccccccc', 'tasks' => [['_id' => 'dddddddddddddddddddddddd', 'title' => 'Fix booking calendar', 'status' => 'In Review',
                'comments' => [['_id' => 'c1', 'text' => 'Ready for QA', 'authorName' => 'Ravi', 'createdAt' => '2026-11-24T01:00:00Z']], 'subTasks' => []]]],
        ]);

        $this->actingAs($user)->getJson('/pm/api/qa-center/tasks/'.$review->id.'/taskmandu')
            ->assertOk()->assertJsonPath('task.comments.0.text', 'Ready for QA');
    }

    public function test_a_task_that_is_really_gone_still_says_so(): void
    {
        $user = User::factory()->create();
        $review = $this->review(['project_id' => 'cccccccccccccccccccccccc', 'task_id' => 'dddddddddddddddddddddddd']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('get')->andReturn(['data' => ['tasks' => []]]);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([['_id' => 'cccccccccccccccccccccccc', 'tasks' => []]]);

        $this->actingAs($user)->getJson('/pm/api/qa-center/tasks/'.$review->id.'/taskmandu')
            ->assertStatus(422)->assertJsonPath('message', 'Taskmandu no longer has this task.');
    }

    public function test_a_standalone_task_loads_its_comments_without_subtasks(): void
    {
        $user = User::factory()->create();
        $review = $this->review(['project_id' => null, 'task_id' => 'eeeeeeeeeeeeeeeeeeeeeeee']);
        $client = $this->mockTaskmandu();
        $client->shouldReceive('get')->with('/tasks/eeeeeeeeeeeeeeeeeeeeeeee')->andReturn(['data' => ['_id' => 'eeeeeeeeeeeeeeeeeeeeeeee', 'title' => 'Solo', 'comments' => [['_id' => 'c1', 'text' => 'Hi', 'authorName' => 'Mia']]]]);

        $this->actingAs($user)->getJson('/pm/api/qa-center/tasks/'.$review->id.'/taskmandu')
            ->assertOk()->assertJsonPath('task.comments.0.text', 'Hi')->assertJsonCount(0, 'subtasks')->assertJsonPath('item.in_project', false);
    }

    // ------------------------------------------------------------ + Project and the pickers

    public function test_every_taskmandu_project_and_staff_member_is_offered_even_with_no_synced_tasks(): void
    {
        $user = User::factory()->create();
        $client = $this->mockTaskmandu(true);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([
            ['_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Maison Eclat', 'tasks' => []],
            ['_id' => 'bbbbbbbbbbbbbbbbbbbbbbbb', 'name' => 'RB Hair', 'tasks' => []],
        ]);
        $client->shouldReceive('paginate')->with('/employees')->andReturn([['employeeId' => 'E1', '_id' => 'u1', 'firstName' => 'Ravi', 'lastName' => 'K']]);
        PmBusiness::firstOrCreate(['name' => 'Custom Co'], ['slug' => 'custom-co']);

        $res = $this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk();
        $this->assertEqualsCanonicalizing(['Maison Eclat', 'RB Hair'], collect($res->json('projects'))->pluck('name')->all());
        $this->assertEqualsCanonicalizing(['Maison Eclat', 'RB Hair', 'Custom Co'], $res->json('businesses'));
        $this->assertSame(['Ravi K'], $res->json('staff'));
        $this->assertContains('Ravi K', $res->json('members'));
        $this->assertSame([], $res->json('warnings'));
    }

    public function test_a_warning_appears_when_taskmandu_lists_cannot_be_loaded(): void
    {
        $user = User::factory()->create();
        $client = $this->mockTaskmandu(true);
        $client->shouldReceive('paginate')->andThrow(new \RuntimeException('down'));

        $res = $this->actingAs($user)->getJson('/pm/api/qa-center')->assertOk();
        $this->assertCount(2, $res->json('warnings'));
    }

    public function test_add_project_links_an_existing_taskmandu_project_as_a_business(): void
    {
        $user = User::factory()->create();
        $client = $this->mockTaskmandu(true);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([['_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Maison Eclat', 'tasks' => []]]);
        $client->shouldNotReceive('post');

        $this->actingAs($user)->postJson('/pm/api/qa-center/projects', ['project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa'])
            ->assertCreated()->assertJsonPath('project.business', 'Maison Eclat')->assertJsonPath('project.created', false);
        $this->assertSame(1, PmBusiness::where('name', 'Maison Eclat')->count());
        $this->assertSame(1, \App\Models\PmBusinessProjectLink::where('taskmandu_project_id', 'aaaaaaaaaaaaaaaaaaaaaaaa')->count());

        // Adding it again does not duplicate anything.
        $this->postJson('/pm/api/qa-center/projects', ['project_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa'])->assertCreated();
        $this->assertSame(1, \App\Models\PmBusinessProjectLink::where('taskmandu_project_id', 'aaaaaaaaaaaaaaaaaaaaaaaa')->count());
    }

    public function test_add_project_creates_it_in_taskmandu_only_when_the_name_is_new(): void
    {
        $user = User::factory()->create();
        $client = $this->mockTaskmandu(true);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([['_id' => 'aaaaaaaaaaaaaaaaaaaaaaaa', 'name' => 'Maison Eclat', 'tasks' => []]]);
        $client->shouldReceive('post')->once()->with('/projects', ['name' => 'Brand New', 'status' => 'Planning'])
            ->andReturn(['data' => ['_id' => 'bbbbbbbbbbbbbbbbbbbbbbbb', 'name' => 'Brand New']]);

        // Same name as an existing Taskmandu project (any case): reused, nothing created.
        $this->actingAs($user)->postJson('/pm/api/qa-center/projects', ['name' => 'maison eclat'])
            ->assertCreated()->assertJsonPath('project.created', false)->assertJsonPath('project.id', 'aaaaaaaaaaaaaaaaaaaaaaaa');

        $this->postJson('/pm/api/qa-center/projects', ['name' => 'Brand New'])
            ->assertCreated()->assertJsonPath('project.created', true)->assertJsonPath('project.id', 'bbbbbbbbbbbbbbbbbbbbbbbb');
        $this->assertTrue(PmBusiness::where('name', 'Brand New')->exists());
    }

    public function test_add_project_needs_a_choice_and_a_reachable_taskmandu(): void
    {
        $user = User::factory()->create();
        $client = $this->mockTaskmandu(true);
        $client->shouldReceive('paginate')->with('/projects')->andReturn([]);

        $this->actingAs($user)->postJson('/pm/api/qa-center/projects', [])->assertStatus(422);
        $this->postJson('/pm/api/qa-center/projects', ['project_id' => 'zzzzzzzzzzzzzzzzzzzzzzzz'])->assertStatus(422);
    }
}
