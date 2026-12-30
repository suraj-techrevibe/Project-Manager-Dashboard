<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmSubtask;
use App\Services\Pm\TaskmanduClient;
use App\Services\Pm\TaskmanduSync;
use App\Services\Pm\TaskQaInboxService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TaskmanduMirrorRefreshTest extends TestCase
{
    use RefreshDatabase;

    public function test_refreshing_one_project_updates_its_tasks_and_subtasks_only(): void
    {
        $client = new class extends TaskmanduClient {
            public array $projects = [];
            public function __construct() {}
            public function paginate(string $path, array $query = []): array { return $path === '/projects' ? array_values($this->projects) : []; }
            public function get(string $path, array $query = []): array { return ['data' => $this->projects[substr($path, strlen('/projects/'))] ?? null]; }
        };
        $task = fn (string $id, array $subs) => ['_id' => $id, 'title' => "Task $id", 'status' => 'Assigned', 'createdAt' => now()->toIso8601String(), 'subTasks' => $subs];
        $sub = fn (string $id, string $title, string $status = 'Assigned') => ['_id' => $id, 'title' => $title, 'status' => $status];
        $client->projects = [
            'a' => ['_id' => 'a', 'name' => 'A', 'tasks' => [$task('t1', [$sub('s1', 'One'), $sub('s2', 'Two')])]],
            'b' => ['_id' => 'b', 'name' => 'B', 'tasks' => [$task('t2', [$sub('s3', 'Three')])]],
        ];
        $sync = new TaskmanduSync($client, app(TaskQaInboxService::class));
        $sync->run();

        $client->projects['a']['tasks'][0]['subTasks'] = [$sub('s1', 'One renamed', 'Completed')];
        $client->projects['b']['tasks'][0]['title'] = 'Changed elsewhere';
        $sync->refreshProject('a');

        $this->assertSame(['One renamed', 'Three'], PmSubtask::orderBy('subtask_id')->pluck('title')->all());
        $card = PmCard::where('task_id', 't1')->first();
        $this->assertSame([1, 1], [(int) $card->subtasks_count, (int) $card->subtasks_completed_count]);
        $this->assertSame('Task t2', PmCard::where('task_id', 't2')->value('title'));
    }

    public function test_a_failed_refresh_changes_nothing_and_does_not_throw(): void
    {
        $client = new class extends TaskmanduClient {
            public function __construct() {}
            public function get(string $path, array $query = []): array { throw new \RuntimeException('down'); }
        };
        (new TaskmanduSync($client, app(TaskQaInboxService::class)))->refreshProject('a');

        $this->assertSame(0, PmCard::count());
    }
}
