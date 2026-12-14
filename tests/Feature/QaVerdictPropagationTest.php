<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmQaTaskReview;
use App\Services\Pm\QaTaskmanduService;
use App\Services\Pm\TaskmanduClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class QaVerdictPropagationTest extends TestCase
{
    use RefreshDatabase;

    private const P = 'cccccccccccccccccccccccc';
    private const T = 'dddddddddddddddddddddddd';

    private function review(string $stage = 'Queue'): PmQaTaskReview
    {
        $review = new PmQaTaskReview;
        $review->forceFill(['external_id' => 'project:'.self::P.':task:'.self::T, 'trigger_status' => 'In Review', 'project_id' => self::P, 'task_id' => self::T, 'task_title' => 'T', 'task_status' => 'Completed', 'qa_stage' => $stage])->save();
        PmCard::query()->create(['external_id' => 'project:'.self::P.':task:'.self::T, 'title' => 'T', 'status' => 'Completed', 'review_status' => 'PENDING', 'project_id' => self::P, 'task_id' => self::T]);

        return $review;
    }

    private function client(): \Mockery\MockInterface
    {
        $c = \Mockery::mock(TaskmanduClient::class);
        $this->app->instance(TaskmanduClient::class, $c);

        return $c;
    }

    public function test_pass_on_a_completed_but_pending_task_decides_the_review(): void
    {
        $review = $this->review();
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])->andReturn(['data' => ['status' => 'Completed', 'reviewStatus' => 'PENDING']]);
        $c->shouldReceive('patch')->once()->with($base.'/review', ['decision' => 'APPROVED', 'feedback' => 'ok'])->andReturn([]);

        app(QaTaskmanduService::class)->applyVerdict($review, true, 'ok');

        $card = PmCard::first();
        $this->assertSame('Completed', $card->status);
        $this->assertSame('APPROVED', $card->review_status);
    }

    public function test_fail_returns_the_task_to_assigned_through_the_review_call(): void
    {
        $review = $this->review();
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('patch')->once()->with($base, ['status' => 'Assigned'])->andThrow(new \RuntimeException('Task status cannot change while review is pending'));
        $c->shouldReceive('patch')->once()->with($base.'/review', ['decision' => 'CHANGES_REQUESTED', 'feedback' => 'broken', 'nextStatus' => 'Assigned'])->andReturn([]);

        app(QaTaskmanduService::class)->applyVerdict($review, false, 'broken');

        $card = PmCard::first();
        $this->assertSame('Assigned', $card->status);
        $this->assertSame('CHANGES_REQUESTED', $card->review_status);
    }

    public function test_plain_status_change_needs_no_review_call_and_updates_the_card(): void
    {
        $review = $this->review();
        $c = $this->client();
        $c->shouldReceive('patch')->once()->andReturn(['data' => ['status' => 'Assigned', 'reviewStatus' => 'NONE']]);

        app(QaTaskmanduService::class)->applyVerdict($review, false, 'x');

        $this->assertSame('Assigned', PmCard::first()->status);
    }

    public function test_apply_verdicts_command_pushes_only_out_of_step_reviews(): void
    {
        $this->review('Passed');
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])->andReturn(['data' => ['status' => 'Completed', 'reviewStatus' => 'PENDING']]);
        $c->shouldReceive('patch')->once()->with($base.'/review', \Mockery::on(fn ($b) => $b['decision'] === 'APPROVED'))->andReturn([]);

        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
        $this->assertSame('APPROVED', PmCard::first()->review_status);

        // Second run: already in step, no more Taskmandu calls.
        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
    }
}
