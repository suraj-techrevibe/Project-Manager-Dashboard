<?php

namespace App\Services\Pm;

use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\PmRoadmapItem;
use Illuminate\Support\Facades\DB;

/**
 * A task is finished when it is completed and, if it is a Taskmandu task, has passed QA. A plan is completed
 * when all its tasks are finished; a goal when all its plans are completed. Reopening work reverses a
 * completion made here, never one set by hand.
 */
class PlanCompletion
{
    /** External ids of tasks whose QA review is Passed. */
    public static function passedIds(): array
    {
        return DB::table('pm_qa_task_reviews')->where('qa_stage', QaStage::PASSED)->pluck('external_id')->flip()->all();
    }

    /** A milestone with no Taskmandu task has nothing for QA to check, so completing it is enough. */
    public static function itemFinished(PmRoadmapItem $item, array $passed): bool
    {
        return $item->status === 'completed' && (! $item->taskCard || isset($passed[$item->taskCard->external_id]));
    }

    public static function run(): void
    {
        $passed = self::passedIds();

        $plans = PmOperationPlan::query()->whereNull('archived_at')
            ->whereNotIn('status', ['rejected', 'archived', 'submitted_for_approval'])
            ->with('roadmapItems.taskCard')->get();

        foreach ($plans as $plan) {
            $items = $plan->roadmapItems->where('status', '!=', 'cancelled');
            self::apply($plan, $items->isNotEmpty() && $items->every(fn ($i) => self::itemFinished($i, $passed)));
        }

        foreach (PmOperationGoal::query()->whereNull('archived_at')->where('status', '!=', 'cancelled')->get() as $goal) {
            $statuses = self::plansOf($goal->id);
            self::apply($goal, $statuses->isNotEmpty() && $statuses->every(fn ($s) => $s === 'completed'));
        }
    }

    /** Statuses of every plan under a goal: its primary goal, a linked goal, or a task tagged to it. Archived count too. */
    private static function plansOf(int $goalId)
    {
        return DB::table('pm_operation_plans')->where('status', '!=', 'rejected')
            ->where(fn ($q) => $q->where('goal_id', $goalId)
                ->orWhereIn('id', DB::table('pm_operation_plan_goals')->where('goal_id', $goalId)->select('plan_id'))
                ->orWhereIn('id', DB::table('pm_roadmap_items')->where('goal_id', $goalId)->whereNotNull('plan_id')->select('plan_id')))
            ->pluck('status');
    }

    private static function apply(PmOperationPlan|PmOperationGoal $model, bool $finished): void
    {
        if ($finished && $model->status !== 'completed') {
            $model->status_before_auto = $model->status;
            $model->status = 'completed';
        } elseif (! $finished && $model->status === 'completed' && $model->status_before_auto) {
            $model->status = $model->status_before_auto;
            $model->status_before_auto = null;
        } else {
            return;
        }
        $model->save();
    }
}
