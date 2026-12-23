<?php

namespace Tests\Unit;

use App\Models\PmCard;
use App\Services\Pm\TaskQaInboxService;
use Tests\TestCase;

class TaskQaInboxServiceTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config([
            'pm.qa.trigger_statuses' => ['In Review'],
            'pm.qa.trigger_tags' => [],
        ]);
    }

    public function test_completed_task_with_pending_taskmandu_review_is_an_in_review_trigger(): void
    {
        $card = new PmCard([
            'status' => 'Completed',
            'review_status' => 'PENDING',
            'tags' => [],
        ]);

        self::assertSame('In Review', app(TaskQaInboxService::class)->triggerLabel($card));
    }

    public function test_approved_completed_task_is_not_an_in_review_trigger(): void
    {
        $card = new PmCard([
            'status' => 'Completed',
            'review_status' => 'APPROVED',
            'tags' => [],
        ]);

        self::assertNull(app(TaskQaInboxService::class)->triggerLabel($card));
    }

    public function test_legacy_in_review_status_remains_supported(): void
    {
        $card = new PmCard([
            'status' => 'In Review',
            'review_status' => 'NONE',
            'tags' => [],
        ]);

        self::assertSame('In Review', app(TaskQaInboxService::class)->triggerLabel($card));
    }

    public function test_in_progress_task_with_pending_review_goes_to_qa(): void
    {
        $card = new PmCard([
            'status' => 'In Progress',
            'review_status' => 'PENDING',
            'tags' => [],
        ]);

        self::assertSame('In Review', app(TaskQaInboxService::class)->triggerLabel($card));
    }

    public function test_cancelled_task_with_pending_review_does_not_go_to_qa(): void
    {
        $card = new PmCard([
            'status' => 'Cancelled',
            'review_status' => 'PENDING',
            'tags' => [],
        ]);

        self::assertNull(app(TaskQaInboxService::class)->triggerLabel($card));
    }
}
