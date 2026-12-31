<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\User;
use App\Services\Pm\ArchiveService;
use App\Services\Pm\TaskmanduSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PmArchiveTest extends TestCase
{
    use RefreshDatabase;

    private function card(array $attrs = []): PmCard
    {
        static $n = 0;
        $n++;

        return PmCard::create($attrs + ['external_id' => "task:t{$n}", 'task_id' => "t{$n}", 'title' => "Task {$n}", 'status' => 'Completed', 'assignee' => 'Ram', 'estimated_hours' => 3,
            'project_id' => 'p1', 'project_name' => 'Site', 'due_at' => '2026-10-01', 'last_activity_at' => now()->subDays(30)]);
    }

    /** Every number the app works out from cards, as returned to the screens. */
    private function numbers(): array
    {
        $strip = function ($v) use (&$strip) {
            if (! is_array($v)) {
                return $v;
            }
            unset($v['generated_at'], $v['archived_at'], $v['completed_at'], $v['restored_at']);

            return array_map($strip, $v);
        };
        $out = [];
        foreach (['today', 'workload', 'reports/overview', 'operation/plans'] as $path) {
            $response = $this->getJson("/pm/api/{$path}");
            $response->assertOk();
            $out[$path] = $strip($response->json());
        }

        return $out;
    }

    public function test_archiving_changes_no_number(): void
    {
        $this->freezeTime();
        $this->actingAs(User::factory()->create());
        foreach (range(1, 12) as $i) {
            $this->card($i % 3 === 0 ? ['status' => 'In Progress'] : []);
        }
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'V1'])->json('plan.id');
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'Linked', 'task_card_id' => PmCard::first()->id])->assertCreated();
        $before = $this->numbers();

        $this->assertSame(8, app(ArchiveService::class)->archive(14));

        $this->assertEquals($before, $this->numbers());
    }

    public function test_only_old_done_tasks_are_archived_and_reopen_or_restore_bring_them_back(): void
    {
        $archive = app(ArchiveService::class);
        $old = $this->card();
        $recent = $this->card(['last_activity_at' => now()->subDays(3)]);
        $review = $this->card(['review_status' => 'PENDING']);
        $this->assertSame(1, $archive->archive(14));
        $this->assertNotNull($old->fresh()->archived_at);
        $this->assertNull($recent->fresh()->archived_at);
        $this->assertNull($review->fresh()->completed_at);

        $this->assertSame(1, $archive->restore($old->task_id));
        $this->assertSame(0, $archive->archive(14), 'a restored task is not re-archived the same night');

        $this->assertSame(2, $archive->archive(null));
        $old->fresh()->update(['review_status' => 'PENDING']);
        $this->assertNull($old->fresh()->archived_at);
        $this->assertNull($old->fresh()->completed_at);

        // A bulk update skips model events; the daily run still puts it right.
        PmCard::whereKey($recent->id)->update(['status' => 'In Progress']);
        $archive->archive(14);
        $this->assertNull($recent->fresh()->archived_at);
    }

    public function test_sync_keeps_the_flag_and_makes_no_duplicate(): void
    {
        $card = $this->card();
        app(ArchiveService::class)->archive(14);
        $sync = app(TaskmanduSync::class);
        $remote = ['_id' => $card->task_id, 'title' => 'Renamed', 'status' => 'Completed', 'updatedAt' => now()->toIso8601String()];
        (new \ReflectionMethod($sync, 'syncStandaloneTask'))->invoke($sync, $remote, []);

        $this->assertSame(1, PmCard::count());
        $this->assertNotNull($card->fresh()->archived_at);
        $this->assertSame('Renamed', $card->fresh()->title);
    }

    public function test_project_list_gets_stubs_with_the_same_counting_fields(): void
    {
        $card = $this->card();
        app(ArchiveService::class)->archive(14);
        $task = ['_id' => $card->task_id, 'title' => 'A', 'status' => 'Completed', 'estimatedHours' => 3, 'description' => str_repeat('x', 500),
            'comments' => [['_id' => 'c1', 'text' => 'long']], 'subTasks' => [['_id' => 's1', 'status' => 'Completed', 'description' => 'long']]];
        $out = app(ArchiveService::class)->stub([['_id' => 'p1', 'tasks' => [$task]]])[0]['tasks'][0];
        $this->assertTrue($out['archived']);
        $this->assertSame(['', 3, 1, 1, 'Completed'], [$out['description'], $out['estimatedHours'], count($out['comments']), count($out['subTasks']), $out['subTasks'][0]['status']]);

        $reopened = app(ArchiveService::class)->stub([['_id' => 'p1', 'tasks' => [['status' => 'In Progress'] + $task]]])[0]['tasks'][0];
        $this->assertArrayNotHasKey('archived', $reopened);
        $this->assertNull($card->fresh()->archived_at);
    }

    public function test_search_is_paginated_and_only_covers_archived(): void
    {
        $this->actingAs(User::factory()->create());
        foreach (range(1, 55) as $i) {
            $this->card(['title' => "Invoice {$i}"]);
        }
        $this->card(['title' => 'Invoice open', 'status' => 'Assigned']);
        $this->postJson('/pm/api/archive/completed')->assertOk()->assertJsonPath('archived', 55);
        $this->getJson('/pm/api/archive/search?q=invoice')->assertJsonCount(50, 'task_ids')->assertJsonPath('total', 55);
        $this->getJson('/pm/api/archive/search?q=invoice&page=2')->assertJsonCount(5, 'task_ids');
        $this->postJson('/pm/api/archive/restore-all')->assertJsonPath('restored', 55);
        $this->assertSame(0, PmCard::query()->archived()->count());
    }

    public function test_finished_plans_archive_by_themselves_and_the_archive_lists_them(): void
    {
        $this->actingAs(User::factory()->create());
        $plan = $this->postJson('/pm/api/operation/plans', ['title' => 'Done plan'])->json('plan.id');
        $open = $this->postJson('/pm/api/operation/plans', ['title' => 'Open plan'])->json('plan.id');
        $this->postJson("/pm/api/operation/plans/{$plan}/roadmap-items", ['title' => 'A', 'status' => 'completed']);
        $this->postJson("/pm/api/operation/plans/{$open}/roadmap-items", ['title' => 'B']);

        // The first run marks it completed; it is archived 14 days after that.
        $this->travel(20)->days();
        $this->artisan('pm:archive')->assertSuccessful();
        $this->getJson('/pm/api/archive/list?type=plans')->assertJsonCount(0, 'items');
        $this->travel(15)->days();
        $this->artisan('pm:archive')->assertSuccessful();

        $this->getJson('/pm/api/archive/list?type=plans')->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.title', 'Done plan')->assertJsonPath('counts.plans', 1);
        $this->postJson("/pm/api/operation/plans/{$plan}/restore")->assertOk();
        $this->artisan('pm:archive');
        $this->getJson('/pm/api/archive/list?type=plans')->assertJsonCount(0, 'items');
    }
}
