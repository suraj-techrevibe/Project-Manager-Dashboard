<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use Illuminate\Support\Facades\DB;

/**
 * Archiving is a display flag only. It never changes status, never deletes and never touches updated_at,
 * so calculations (which read every card) give the same numbers.
 */
class ArchiveService
{
    /** Bulk updates skip model events, so put completed_at/archived_at right before archiving. */
    public function reconcile(): void
    {
        $done = PmCard::query()->done()->select('id');
        DB::table('pm_cards')->whereIn('id', $done)->whereNull('completed_at')->update(['completed_at' => now()]);
        DB::table('pm_cards')->whereNotIn('id', PmCard::query()->done()->select('id'))
            ->where(fn ($q) => $q->whereNotNull('completed_at')->orWhereNotNull('archived_at'))
            ->update(['completed_at' => null, 'archived_at' => null, 'restored_at' => null]);
    }

    /** @param int|null $days Done for longer than this; null archives everything that is done. */
    public function archive(?int $days): int
    {
        $this->reconcile();
        $query = PmCard::query()->done()->notArchived();
        if ($days !== null) {
            $cutoff = now()->subDays($days);
            $query->where('completed_at', '<', $cutoff)->where(fn ($q) => $q->whereNull('restored_at')->orWhere('restored_at', '<', $cutoff));
        }

        return DB::table('pm_cards')->whereIn('id', $query->select('id'))->update(['archived_at' => now()]);
    }

    /** A restored task gets a fresh waiting period, so tonight's run does not archive it again. */
    public function restore(?string $taskId): int
    {
        return DB::table('pm_cards')->when($taskId !== null, fn ($q) => $q->where('task_id', $taskId))->whereNotNull('archived_at')
            ->update(['archived_at' => null, 'restored_at' => now()]);
    }

    /**
     * Swap archived tasks in Taskmandu project payloads for light stubs. The stub keeps every field that
     * progress, counts and hours are worked out from; only the heavy text and file data is dropped.
     * A task that Taskmandu no longer shows as done is un-archived instead.
     */
    public function stub(array $projects): array
    {
        $archived = DB::table('pm_cards')->whereNotNull('archived_at')->whereNotNull('task_id')->pluck('task_id')->flip();
        if ($archived->isEmpty()) {
            return $projects;
        }
        $reopened = [];
        $ids = fn (array $rows) => array_map(fn ($r) => array_intersect_key((array) $r, ['_id' => 1]), $rows);
        $light = fn (array $t) => array_merge($t, [
            'description' => '', 'comments' => $ids($t['comments'] ?? []), 'attachments' => $ids($t['attachments'] ?? []),
        ]);

        foreach ($projects as &$project) {
            foreach ($project['tasks'] ?? [] as $i => $task) {
                if (! $archived->has($task['_id'] ?? '')) {
                    continue;
                }
                if (($task['status'] ?? '') !== 'Completed' || strtoupper((string) ($task['reviewStatus'] ?? '')) === 'PENDING') {
                    $reopened[] = $task['_id'];

                    continue;
                }
                $task['subTasks'] = array_map($light, $task['subTasks'] ?? []);
                $project['tasks'][$i] = $light($task) + ['archived' => true];
            }
        }
        unset($project);
        if ($reopened) {
            DB::table('pm_cards')->whereIn('task_id', $reopened)->update(['archived_at' => null, 'completed_at' => null]);
        }

        return $projects;
    }
}
