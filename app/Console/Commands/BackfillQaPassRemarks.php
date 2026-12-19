<?php

namespace App\Console\Commands;

use App\Models\PmQaTaskReview;
use App\Services\Pm\QaStage;
use App\Services\Pm\QaTaskmanduService;
use Illuminate\Console\Command;

/**
 * Leaves a "QA passed: ..." comment on every Taskmandu task QA already passed, for tasks that were completed
 * before the QA Center started posting it. Tasks that already have a "QA passed" comment are skipped.
 */
class BackfillQaPassRemarks extends Command
{
    protected $signature = 'pm:qa:backfill-pass-remarks {--dry-run : List the tasks that would get a comment} {--code=* : Only these QA codes}';

    protected $description = 'Post a "QA passed" comment on Taskmandu tasks that QA passed without one';

    public function handle(QaTaskmanduService $taskmandu): int
    {
        $posted = 0;
        $skipped = 0;
        $failed = 0;

        $reviews = PmQaTaskReview::query()
            ->where('qa_stage', QaStage::PASSED)
            ->whereNotNull('task_id')
            ->when($this->option('code'), fn ($q, $codes) => $q->whereIn('qa_code', $codes))
            ->orderBy('id')->get();

        foreach ($reviews as $review) {
            if ($this->option('dry-run')) {
                $this->line('would post on '.$review->qa_code.': '.str_replace("\n", ' | ', $taskmandu->passRemark($review)));

                continue;
            }
            try {
                $taskmandu->postPassRemark($review, '', true) ? $posted++ : $skipped++;
            } catch (\Throwable $e) {
                $failed++;
                $this->warn($review->qa_code.': '.$e->getMessage());
            }
        }

        $this->info("posted {$posted}, already had one {$skipped}, failed {$failed}");

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
