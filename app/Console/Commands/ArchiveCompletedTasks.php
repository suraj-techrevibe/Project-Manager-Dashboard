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
        $this->info($archive->archive((int) config('pm.archive.days', 14)).' task(s) archived.');

        return self::SUCCESS;
    }
}
