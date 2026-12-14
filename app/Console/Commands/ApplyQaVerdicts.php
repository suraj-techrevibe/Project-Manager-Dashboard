<?php

namespace App\Console\Commands;

use App\Models\PmCard;
use App\Models\PmQaTaskReview;
use App\Services\Pm\QaStage;
use App\Services\Pm\QaTaskmanduService;
use Illuminate\Console\Command;
use Illuminate\Validation\ValidationException;

/**
 * Pushes QA verdicts recorded in the QA Center to Taskmandu when Taskmandu still disagrees:
 * Passed -> Completed (review APPROVED), Failed -> Assigned (review CHANGES_REQUESTED).
 */
class ApplyQaVerdicts extends Command
{
    protected $signature = 'pm:qa:apply-verdicts {--dry-run : List what would change without calling Taskmandu} {--code=* : Only these QA codes}';

    protected $description = 'Apply recorded QA Pass/Fail verdicts to Taskmandu tasks that are still out of step';

    public function handle(QaTaskmanduService $taskmandu): int
    {
        $failures = 0;
        $stuck = [];
        $reviews = PmQaTaskReview::query()
            ->whereIn('qa_stage', [QaStage::PASSED, QaStage::FAILED])
            ->whereNotNull('task_id')
            ->when($this->option('code'), fn ($q, $codes) => $q->whereIn('qa_code', $codes))
            ->orderBy('id')->get();

        foreach ($reviews as $review) {
            $passed = $review->qa_stage === QaStage::PASSED;
            $card = PmCard::query()->where('task_id', $review->task_id)
                ->when(filled($review->project_id), fn ($q) => $q->where('project_id', $review->project_id))->first();
            if (! $card || ! $this->outOfStep($card, $passed)) {
                continue;
            }
            $line = sprintf('%s %s: %s/%s -> %s', $review->qa_code, $passed ? 'Pass' : 'Fail', $card->status, $card->review_status, $passed ? 'Completed' : 'Assigned');
            if ($this->option('dry-run')) {
                $this->line('would apply '.$line);

                continue;
            }
            try {
                $warning = $taskmandu->applyVerdict($review, $passed, $passed ? 'QA passed in the QA Center.' : (string) ($review->qa_fail_note ?: 'Failed QA. See the QA Center.'));
                if ($warning) {
                    $failures++;
                    if (str_contains($warning, 'pending review is stuck')) {
                        $stuck[] = $review->qa_code;
                    } else {
                        $this->warn($review->qa_code.': '.$warning);
                    }

                    continue;
                }
                $card->forceFill(['status' => $passed ? 'Completed' : 'Assigned', 'review_status' => $passed ? 'APPROVED' : 'CHANGES_REQUESTED'])->save();
                $this->info('applied '.$line);
            } catch (ValidationException $e) {
                $failures++;
                $this->error($review->qa_code.': '.implode(' ', collect($e->errors())->flatten()->all()));
            }
        }

        if ($stuck) {
            $this->warn(count($stuck).' not updated: the live Taskmandu server still refuses these older reviews. Your QA results are saved here. Deploy the latest Taskmandu, then send verdicts again.');
            $this->warn(implode(', ', $stuck));
        }

        return $failures ? self::FAILURE : self::SUCCESS;
    }

    private function outOfStep(PmCard $card, bool $passed): bool
    {
        return $passed
            ? $card->status !== 'Completed' || $card->review_status === 'PENDING'
            : $card->status !== 'Assigned' || $card->review_status === 'PENDING';
    }
}
