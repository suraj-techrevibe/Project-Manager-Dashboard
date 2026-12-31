<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmQaTaskReview;
use App\Services\Pm\ArchiveService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ArchiveRequiresQaPassedTest extends TestCase
{
    use RefreshDatabase;

    public function test_only_completed_tasks_with_a_passed_qa_review_are_archived(): void
    {
        $passed = $this->card('task:passed', 'Completed');
        $failed = $this->card('task:failed', 'Completed');
        $withoutQa = $this->card('task:no-qa', 'Completed');
        $pending = $this->card('task:pending', 'Completed', 'PENDING');

        $this->review('task:passed', 'Passed');
        $this->review('task:failed', 'Failed');
        $this->review('task:pending', 'Queue');

        $count = app(ArchiveService::class)->archive(null);

        $this->assertSame(1, $count);
        $this->assertNotNull($passed->fresh()->archived_at);
        $this->assertNull($failed->fresh()->archived_at);
        $this->assertNull($withoutQa->fresh()->archived_at);
        $this->assertNull($pending->fresh()->archived_at);
    }

    public function test_legacy_archived_task_without_passed_qa_is_restored_by_reconciliation(): void
    {
        $card = $this->card('task:legacy', 'Completed');
        $card->forceFill(['archived_at' => now(), 'completed_at' => now()])->save();

        app(ArchiveService::class)->reconcile();

        $this->assertNull($card->fresh()->archived_at);
    }

    private function card(string $externalId, string $status, ?string $reviewStatus = null): PmCard
    {
        return PmCard::query()->create([
            'external_id' => $externalId,
            'task_id' => str_replace('task:', '', $externalId),
            'title' => $externalId,
            'status' => $status,
            'review_status' => $reviewStatus,
        ]);
    }

    private function review(string $externalId, string $stage): PmQaTaskReview
    {
        return PmQaTaskReview::query()->create([
            'external_id' => $externalId,
            'trigger_status' => 'In Review',
            'task_id' => str_replace('task:', '', $externalId),
            'task_title' => $externalId,
            'task_status' => 'Completed',
            'qa_stage' => $stage,
        ]);
    }
}
