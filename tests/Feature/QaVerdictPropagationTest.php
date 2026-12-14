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

    public function test_apply_verdicts_command_pushes_only_out_of_step_reviews(): void
    {
        $this->review('Passed');
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('patch')->once()->with($base, ['status' => 'Completed'])->andReturn(['data' => ['tasks' => [['_id' => self::T, 'status' => 'Completed', 'reviewStatus' => 'PENDING']]]]);
        $c->shouldReceive('patch')->once()->with($base.'/review', \Mockery::on(fn ($b) => $b['decision'] === 'APPROVED'))->andReturn([]);

        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
        $this->assertSame('APPROVED', PmCard::first()->review_status);

        // Second run: already in step, no more Taskmandu calls.
        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
    }

    public function test_requeue_submits_the_task_for_review_again(): void
    {
        $review = $this->review('Failed');
        $c = $this->client();
        $c->shouldReceive('post')->once()->with('/projects/'.self::P.'/tasks/'.self::T.'/submit-review', [])->andReturn([]);

        $this->assertNull(app(QaTaskmanduService::class)->requeue($review));
    }

    public function test_requeue_warns_but_does_not_throw_when_taskmandu_refuses(): void
    {
        $review = $this->review('Passed');
        $c = $this->client();
        $c->shouldReceive('post')->once()->andThrow(new \RuntimeException('This task cannot be submitted from its current status'));

        $this->assertStringContainsString('Re-queued in QA only', (string) app(QaTaskmanduService::class)->requeue($review));
    }
}
