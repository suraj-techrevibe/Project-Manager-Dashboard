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
        // The pass also leaves a "QA passed" remark on the task.
        $c->shouldReceive('get')->with('/projects/'.self::P)->andReturn($this->project([]));
        $c->shouldReceive('post')->once()->with($base.'/comments', \Mockery::on(fn ($b) => str_starts_with($b['text'], 'QA passed')))->andReturn([]);

        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
        $this->assertSame('APPROVED', PmCard::first()->review_status);

        // Second run: already in step, no more Taskmandu calls.
        $this->artisan('pm:qa:apply-verdicts')->assertSuccessful();
    }

    /** Taskmandu's project payload with the test task carrying these comments. */
    private function project(array $comments): array
    {
        return ['data' => ['_id' => self::P, 'tasks' => [['_id' => self::T, 'status' => 'Completed', 'comments' => $comments]]]];
    }

    public function test_pass_remark_lists_the_checks_that_passed(): void
    {
        $review = $this->review('Passed');
        \App\Models\PmQaCheck::query()->where('item_id', $review->id)->update(['is_done' => true]);
        $review->forceFill(['qa_remarks' => 'Tested on Safari too'])->save();

        $text = app(QaTaskmanduService::class)->passRemark($review, 'Looks good');

        $this->assertStringStartsWith('QA passed: 3 checks verified.', $text);
        $this->assertStringContainsString('- Works on mobile', $text);
        $this->assertStringContainsString('Remarks: Tested on Safari too', $text);
        $this->assertStringContainsString('Note: Looks good', $text);
    }

    public function test_backfill_posts_once_and_skips_tasks_that_already_have_a_qa_passed_comment(): void
    {
        $review = $this->review('Passed');
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('get')->with('/projects/'.self::P)->once()->andReturn($this->project([]));
        $c->shouldReceive('post')->once()->with($base.'/comments', \Mockery::on(fn ($b) => str_starts_with($b['text'], 'QA passed')))->andReturn([]);
        $this->assertTrue(app(QaTaskmanduService::class)->postPassRemark($review, '', true));

        $c->shouldReceive('get')->with('/projects/'.self::P)->once()->andReturn($this->project([['text' => 'QA passed: 3 checks verified.']]));
        $this->assertFalse(app(QaTaskmanduService::class)->postPassRemark($review, '', true));
    }

    public function test_qa_comments_are_never_repeated_on_the_task(): void
    {
        $review = $this->review('Failed');
        $c = $this->client();
        $base = '/projects/'.self::P.'/tasks/'.self::T;
        $c->shouldReceive('get')->with('/projects/'.self::P)->andReturn($this->project([['text' => 'QA failed. Button is broken']]));
        $c->shouldReceive('patch')->with($base, ['status' => 'Assigned'])->andReturn([]);
        $c->shouldReceive('post')->never();

        $this->assertNull(app(QaTaskmanduService::class)->applyVerdict($review, false, 'Button is broken'));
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
