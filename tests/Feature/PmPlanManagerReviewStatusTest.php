<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmPlanManagerReviewStatusTest extends TestCase
{
    use RefreshDatabase;

    public function test_tasks_awaiting_review_show_as_in_review_not_completed(): void
    {
        $this->actingAs(User::factory()->create());
        $mk = fn (string $id, string $status, string $review) => PmCard::create(['external_id' => $id, 'task_id' => $id, 'title' => "T$id", 'status' => $status, 'review_status' => $review]);
        $mk('1', 'Completed', 'PENDING');   // submitted, awaiting QA approval
        $mk('2', 'Completed', 'APPROVED');  // really finished
        $mk('3', 'In Progress', 'NONE');
        $mk('4', 'In Review', 'NONE');

        $cards = collect($this->getJson('/pm/api/plan-manager/external')->assertOk()->json('cards'))->pluck('status', 'task_id');

        $this->assertSame('In Review', $cards['1']);
        $this->assertArrayNotHasKey('2', $cards->all());
        $this->assertSame('In Progress', $cards['3']);
        $this->assertSame('In Review', $cards['4']);
    }
}
