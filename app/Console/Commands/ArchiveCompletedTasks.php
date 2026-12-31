<?php

namespace App\Console\Commands;

use App\Services\Pm\ArchiveService;
use App\Services\Pm\PlanCompletion;
use Illuminate\Console\Command;

class ArchiveCompletedTasks extends Command
{
    protected $signature = 'pm:archive';

    protected $description = 'Archive QA-passed completed tasks after the configured waiting period';

    public function handle(ArchiveService $archive): int
    {
        $days = (int) config('pm.archive.days', 14);
        $this->info($archive->archive($days).' task(s) archived.');
        PlanCompletion::run();
        $done = $archive->archiveOperations($days);
        $this->info("{$done['plans']} plan(s) and {$done['goals']} goal(s) archived.");

        $this->info($archive->archiveActions($days).' action item(s) archived.');

        return self::SUCCESS;
    }
}
