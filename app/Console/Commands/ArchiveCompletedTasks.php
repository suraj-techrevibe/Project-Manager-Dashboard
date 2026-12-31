<?php

namespace App\Console\Commands;

use App\Services\Pm\ArchiveService;
use Illuminate\Console\Command;

class ArchiveCompletedTasks extends Command
{
    protected $signature = 'pm:archive';

    protected $description = 'Archive tasks that have been done for longer than the configured number of days';

    public function handle(ArchiveService $archive): int
    {
        $days = (int) config('pm.archive.days', 14);
        $this->info($archive->archive($days).' task(s) archived.');
        $done = $archive->archiveOperations($days);
        $this->info("{$done['plans']} plan(s) and {$done['goals']} goal(s) archived.");

        return self::SUCCESS;
    }
}
