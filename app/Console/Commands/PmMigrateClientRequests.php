<?php

namespace App\Console\Commands;

use App\Models\PmIntake;
use App\Models\PmPlanWorkspace;
use App\Services\Pm\CapacityService;
use Illuminate\Console\Command;

/**
 * Copies the old "Client work" requests (inside the Plan Manager JSON) into Requests & Ideas.
 * The JSON is never modified or deleted. Safe to run again: each request is copied once.
 */
class PmMigrateClientRequests extends Command
{
    protected $signature = 'pm:migrate-client-requests {--dry-run : Show what would be copied without writing}';

    protected $description = 'Copy Client work requests into Requests & Ideas (read-only copy; the old data stays untouched)';

    private const STATUS = [
        'unassessed' => 'received', 'estimating' => 'in_review', 'capacity_review' => 'in_review',
        'proposed' => 'in_review', 'deferred' => 'deferred', 'declined' => 'rejected', 'approved' => 'approved',
    ];

    private const PRIORITY = ['urgent' => 'critical', 'high' => 'high', 'normal' => 'medium', 'low' => 'low'];

    public function handle(CapacityService $capacity): int
    {
        $doc = PmPlanWorkspace::current()->data ?? [];
        $plans = collect($doc['plans'] ?? [])->keyBy(fn ($p) => (int) ($p['id'] ?? 0));
        $staff = collect($doc['staff'] ?? [])->keyBy(fn ($s) => (string) ($s['id'] ?? ''));
        $dry = (bool) $this->option('dry-run');
        $made = $skipped = 0;

        foreach ($doc['requests'] ?? [] as $r) {
            $key = 'client:'.(int) ($r['id'] ?? 0);
            if (PmIntake::where('legacy_key', $key)->exists()) {
                $skipped++;

                continue;
            }
            $status = self::STATUS[$r['status'] ?? 'unassessed'] ?? 'received';
            $allocations = null;
            $note = null;
            if ($status === 'approved') {
                // Approved ones already created plan tasks, so their hours are counted in the plan. Do not count twice.
                $note = 'Approved in Client work. Its hours are already in the weekly plan tasks.';
            } elseif (! empty($r['weekly_allocations']) && isset($plans[(int) ($r['plan_id'] ?? 0)])) {
                $week = $capacity->week($plans[(int) $r['plan_id']]['start'])[0];
                $allocations = [];
                foreach ($r['weekly_allocations'] as $pid => $h) {
                    if ((float) $h > 0) {
                        $allocations[] = ['week' => $week, 'person_id' => (string) $pid, 'name' => (string) ($staff[(string) $pid]['name'] ?? $pid), 'hours' => (float) $h];
                    }
                }
            }
            $this->line(($dry ? '[dry-run] ' : '').sprintf('%s → %s (%s)', $key, $r['project_name'] ?? '?', $status));
            if (! $dry) {
                PmIntake::create([
                    'kind' => 'request',
                    'status' => $status,
                    'priority' => self::PRIORITY[$r['urgency'] ?? 'normal'] ?? 'medium',
                    'title' => mb_substr(trim((string) ($r['project_name'] ?? 'Client request')) ?: 'Client request', 0, 200),
                    'description' => trim((string) ($r['scope'] ?? '')).(trim((string) ($r['notes'] ?? '')) !== '' ? "\n\nNotes: ".trim((string) $r['notes']) : ''),
                    'source_type' => 'client',
                    'source_name' => $r['client_name'] ?? null,
                    'client_name' => $r['client_name'] ?? null,
                    'project_to_create' => $r['project_name'] ?? null,
                    'requested_due_at' => ! empty($r['deadline']) ? $r['deadline'] : null,
                    'estimate_hours' => ($r['estimate_hours'] ?? 0) > 0 ? $r['estimate_hours'] : null,
                    'allocations' => $allocations,
                    'decision_notes' => $note,
                    'legacy_key' => $key,
                ]);
            }
            $made++;
        }

        $this->info(($dry ? 'Would copy ' : 'Copied ')."{$made} request(s); {$skipped} already copied. The Client work data was not changed.");

        return self::SUCCESS;
    }
}
