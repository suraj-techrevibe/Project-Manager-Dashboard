<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Services\Pm\FlagService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TodayQaSeparationTest extends TestCase
{
    use RefreshDatabase;

    private function card(string $id, string $status, string $review, string $due = '2020-01-01'): void
    {
        PmCard::query()->create(['external_id' => 'project:p:task:'.$id, 'title' => $id, 'status' => $status, 'review_status' => $review, 'project_id' => 'p', 'task_id' => $id, 'assignee' => 'Dev', 'due_at' => $due, 'last_activity_at' => now()->subDays(4)]);
    }

    public function test_tasks_waiting_in_qa_are_not_overdue_or_stuck_but_sent_back_ones_are(): void
    {
        $this->card('a', 'Awaiting Review', 'PENDING');
        $this->card('b', 'Completed', 'PENDING');
        $this->card('c', 'Assigned', 'CHANGES_REQUESTED');

        $flags = app(FlagService::class)->all();
        $types = fn (string $task) => $flags->where('task_id', $task)->pluck('type')->all();

        $this->assertSame(['in_qa'], $types('a'));
        $this->assertSame(['in_qa'], $types('b'));
        $this->assertContains('sent_back', $types('c'));
        $this->assertContains('overdue', $types('c'));

        $m = app(FlagService::class)->metrics($flags);
        $this->assertSame(2, $m['in_qa']);
        $this->assertSame(1, $m['sent_back']);
        $this->assertSame(1, $m['overdue']);
    }

    public function test_workload_keeps_qa_tasks_out_of_overdue_and_hours(): void
    {
        $this->card('a', 'Awaiting Review', 'PENDING');
        $this->card('b', 'Completed', 'PENDING');
        $this->card('c', 'Assigned', 'CHANGES_REQUESTED');
        PmCard::query()->update(['estimated_hours' => 8]);

        $row = collect(app(FlagService::class)->workload())->firstWhere('name', 'Dev');

        $this->assertSame(3, $row['open']);
        $this->assertSame(2, $row['in_qa']);
        $this->assertSame(1, $row['overdue']);
        $this->assertEquals(8.0, $row['week_hours']);
    }
}
