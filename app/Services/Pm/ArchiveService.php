<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Services\Pm\QaStage;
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
        // Legacy archived rows must also satisfy the stricter rule: Completed and QA Passed.
        DB::table('pm_cards')->whereNotIn('id', $this->qaPassedCompletedCards()->select('pm_cards.id'))
            ->where(fn ($q) => $q->whereNotNull('completed_at')->orWhereNotNull('archived_at'))
            ->update([
                'completed_at' => DB::raw("CASE WHEN status = 'Completed' AND (review_status IS NULL OR review_status != 'PENDING') THEN completed_at ELSE NULL END"),
                'archived_at' => null,
                'restored_at' => null,
            ]);
    }

    /**
     * Only tasks whose current Taskmandu state is Completed and whose matching QA Center
     * task review has a Passed verdict are eligible for archiving.
     */
    private function qaPassedCompletedCards()
    {
        return PmCard::query()->done()->whereExists(function ($query) {
            $query->selectRaw('1')->from('pm_qa_task_reviews')
                ->whereColumn('pm_qa_task_reviews.external_id', 'pm_cards.external_id')
                ->where('pm_qa_task_reviews.qa_stage', QaStage::PASSED);
        });
    }

    /** @param int|null $days QA-passed completed tasks done for longer than this; null archives all eligible tasks. */
    public function archive(?int $days): int
    {
        $this->reconcile();
        $query = $this->qaPassedCompletedCards()->notArchived();
        if ($days !== null) {
            $cutoff = now()->subDays($days);
            $query->where('completed_at', '<', $cutoff)->where(fn ($q) => $q->whereNull('restored_at')->orWhere('restored_at', '<', $cutoff));
        }

        return DB::table('pm_cards')->whereIn('id', $query->select('id'))->update(['archived_at' => now()]);
    }

    /**
     * Archives completed goals and plans. A goal only goes once none of its plans is left in the list.
     * Status and updated_at are never touched.
     *
     * @param  int|null  $days  Done for longer than this; null archives everything completed.
     * @return array{plans:int,goals:int}
     */
    /** Rejected plans, and plans whose tasks are all finished, once nothing has changed for the waiting period. */
    private function archiveFinishedPlans(\DateTimeInterface $cutoff): int
    {
        $items = fn () => DB::table('pm_roadmap_items')->whereColumn('pm_roadmap_items.plan_id', 'pm_operation_plans.id');
        $open = fn () => $items()->whereNotIn('status', ['completed', 'cancelled']);

        // A task reopened after its plan was archived brings the plan back.
        DB::table('pm_operation_plans')->whereNotNull('archived_at')->whereNotIn('status', ['completed', 'rejected', 'archived'])
            ->whereExists($open()->whereColumn('pm_roadmap_items.updated_at', '>', 'pm_operation_plans.archived_at'))
            ->update(['archived_at' => null]);

        return DB::table('pm_operation_plans')->whereNull('archived_at')->where('status', '!=', 'submitted_for_approval')
            ->where('updated_at', '<', $cutoff)
            ->where(fn ($q) => $q->whereNull('restored_at')->orWhere('restored_at', '<', $cutoff))
            ->whereNotExists($items()->where('updated_at', '>=', $cutoff))
            ->where(fn ($q) => $q->where('status', 'rejected')->orWhere(fn ($q) => $q->whereExists($items()->where('status', 'completed'))->whereNotExists($open())))
            ->update(['archived_at' => now()]);
    }

    /** Done action-list items leave the list after the waiting period. */
    public function archiveActions(int $days): int
    {
        return DB::table('pm_action_items')->where('status', 'Done')->where('updated_at', '<', now()->subDays($days))->update(['status' => 'Archived']);
    }

    public function archiveOperations(?int $days): array
    {
        $due = function (string $table) use ($days) {
            $query = DB::table($table)->where('status', 'completed')->whereNull('archived_at');
            if ($days !== null) {
                $cutoff = now()->subDays($days);
                $query->where('completed_at', '<', $cutoff)->where(fn ($q) => $q->whereNull('restored_at')->orWhere('restored_at', '<', $cutoff));
            }

            return $query;
        };
        $plans = $due('pm_operation_plans')->update(['archived_at' => now()]);
        if ($days !== null) {
            $plans += $this->archiveFinishedPlans(now()->subDays($days));
        }
        $goals = $due('pm_operation_goals')->whereNotIn('id', $this->goalsInUse())->update(['archived_at' => now()]);

        if ($days !== null) {
            // Every plan under the goal has been archived. A goal with no plan yet stays.
            $cutoff = now()->subDays($days);
            $goals += DB::table('pm_operation_goals')->whereNull('archived_at')->where('updated_at', '<', $cutoff)
                ->where(fn ($q) => $q->whereNull('restored_at')->orWhere('restored_at', '<', $cutoff))
                ->whereIn('id', DB::table('pm_operation_plans')->whereNotNull('goal_id')->whereNotNull('archived_at')->select('goal_id'))
                ->whereNotIn('id', $this->goalsInUse())->update(['archived_at' => now()]);
        }

        return ['plans' => $plans, 'goals' => $goals];
    }

    /** Goals that still have an unarchived plan. */
    public function goalsInUse(): array
    {
        $primary = DB::table('pm_operation_plans')->whereNull('archived_at')->whereNotNull('goal_id')->pluck('goal_id');
        $linked = DB::table('pm_operation_plan_goals')->join('pm_operation_plans', 'pm_operation_plans.id', '=', 'plan_id')
            ->whereNull('pm_operation_plans.archived_at')->pluck('pm_operation_plan_goals.goal_id');
        $tagged = DB::table('pm_roadmap_items')->join('pm_operation_plans', 'pm_operation_plans.id', '=', 'plan_id')
            ->whereNull('pm_operation_plans.archived_at')->whereNotNull('pm_roadmap_items.goal_id')->pluck('pm_roadmap_items.goal_id');

        return $primary->merge($linked)->merge($tagged)->unique()->values()->all();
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
