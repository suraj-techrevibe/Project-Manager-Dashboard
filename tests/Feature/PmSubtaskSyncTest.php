<?php

namespace Tests\Feature;

use App\Services\Pm\TaskmanduClient;
use App\Services\Pm\TaskmanduSync;
use App\Services\Pm\TaskQaInboxService;
use Tests\TestCase;

class PmSubtaskSyncTest extends TestCase
{
    private object $client;

    private function sync(): TaskmanduSync
    {
        $this->client = new class extends TaskmanduClient {
            public array $calls = [];
            public function __construct() {}
            public function post(string $path, array $body = []): array { $this->calls[] = ['post', $path, $body]; return []; }
            public function patch(string $path, array $body = []): array { $this->calls[] = ['patch', $path, $body]; return []; }
            public function delete(string $path, array $body = []): array { $this->calls[] = ['delete', $path]; return []; }
        };

        return new TaskmanduSync($this->client, app(TaskQaInboxService::class));
    }

    private function task(array ...$subs): array
    {
        return ['_id' => 't1', 'assignedToId' => ['old'], 'subTasks' => $subs];
    }

    private function sub(string $id, string $title, array $extra = []): array
    {
        return $extra + ['_id' => $id, 'title' => $title, 'assignedToId' => ['old'], 'status' => 'Assigned', 'comments' => []];
    }

    private function want(string $title, ?string $id = null, string $who = 'old'): array
    {
        return ['title' => $title, 'assignee_employee_id' => $who, 'existing_subtask_id' => $id, 'follow_owner' => true];
    }

    private function send(array $known, array $desired, array $removed = []): array
    {
        return $this->sync()->syncProjectTaskSubtasks('p', 't1', $desired, 'PM', $known, $removed);
    }

    public function test_a_renamed_subtask_is_renamed_not_duplicated(): void
    {
        $this->send($this->task($this->sub('s1', 'Build: Old name')), [$this->want('Build: New name', 's1')]);

        $this->assertSame([['patch', '/projects/p/tasks/t1/subtasks/s1', ['title' => 'Build: New name']]], $this->client->calls);
    }

    public function test_an_unprefixed_taskmandu_title_is_left_alone(): void
    {
        $this->send($this->task($this->sub('s1', 'Fix header')), [$this->want('Build: Fix header', 's1')]);
        $this->assertSame([], $this->client->calls);

        $this->send($this->task($this->sub('s1', 'Fix header')), [$this->want('Build: Fix header')]);
        $this->assertSame([], $this->client->calls);
    }

    public function test_a_new_owner_moves_only_subtasks_that_were_still_on_the_old_one(): void
    {
        $this->send(
            $this->task($this->sub('s1', 'Build: A'), $this->sub('s2', 'Build: B', ['assignedToId' => ['someone']])),
            [$this->want('Build: A', 's1', 'new'), $this->want('Build: B', 's2', 'new')],
        );

        $this->assertSame([['patch', '/projects/p/tasks/t1/subtasks/s1', ['assignedToId' => ['new']]]], $this->client->calls);
    }

    public function test_only_listed_untouched_subtasks_are_deleted(): void
    {
        $result = $this->send(
            $this->task(
                $this->sub('s1', 'Remove me'),
                $this->sub('s2', 'Finished', ['status' => 'Completed']),
                $this->sub('s3', 'Discussed', ['comments' => [['text' => 'hi']]]),
                $this->sub('s4', 'Added in Taskmandu'),
            ),
            [],
            ['s1', 's2', 's3', 'gone'],
        );

        $this->assertSame([['delete', '/projects/p/tasks/t1/subtasks/s1']], $this->client->calls);
        $this->assertSame(['Finished', 'Discussed'], $result['kept']);
        $this->assertSame(1, $result['removed']);
    }

    public function test_a_new_subtask_is_created(): void
    {
        $this->send($this->task($this->sub('s1', 'Build: A')), [$this->want('Build: A', 's1'), $this->want('Test: A')]);

        $this->assertCount(1, $this->client->calls);
        $this->assertSame('post', $this->client->calls[0][0]);
    }
}
