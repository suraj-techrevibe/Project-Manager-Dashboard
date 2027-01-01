<?php

namespace App\Http\Controllers;

use App\Models\PmCard;
use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\PmOperationPlanRevision;
use App\Models\PmPlanWorkspace;
use App\Models\PmRoadmapItem;
use App\Services\Pm\ArchiveService;
use App\Services\Pm\MilestoneSync;
use App\Services\Pm\PlanCompletion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class PmOperationWorkspaceController extends Controller
{
    private const GOAL_TYPES = ['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'];
    private ?array $qaPassed = null;

    private const GOAL_STATUSES = ['active', 'completed', 'cancelled'];
    private const PRIORITIES = ['auto', 'urgent', 'high', 'medium', 'low'];
    private const PLAN_STATUSES = ['draft', 'submitted_for_approval', 'changes_requested', 'approved', 'rejected', 'in_progress', 'completed', 'archived'];

    public function goals(Request $request): JsonResponse
    {
        MilestoneSync::run();
        PlanCompletion::run();
        $filters = $request->validate([
            'q' => 'nullable|string|max:200',
            'business_id' => 'nullable|integer',
            'type' => ['nullable', Rule::in(self::GOAL_TYPES)],
            'priority' => ['nullable', Rule::in(self::PRIORITIES)],
            'status' => ['nullable', Rule::in(self::GOAL_STATUSES)],
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d',
            'sort' => ['nullable', Rule::in(['deadline', 'priority', 'created'])],
        ]);

        $query = PmOperationGoal::query()->with('business:id,name,slug');
        if (!empty($filters['q'])) {
            $term = trim($filters['q']);
            $query->where(fn ($q) => $q->where('title', 'like', "%{$term}%")->orWhere('description', 'like', "%{$term}%")->orWhere('source_notes', 'like', "%{$term}%"));
        }
        foreach (['business_id' => 'business_id', 'type' => 'goal_type', 'status' => 'status'] as $filter => $column) {
            if (!empty($filters[$filter])) $query->where($column, $filters[$filter]);
        }
        if (!empty($filters['from'])) $query->whereDate('target_date', '>=', $filters['from']);
        if (!empty($filters['to'])) $query->whereDate('target_date', '<=', $filters['to']);
        if (($filters['sort'] ?? null) === 'created') $query->latest();
        elseif (($filters['sort'] ?? null) === 'deadline') $query->orderByRaw('CASE WHEN target_date IS NULL THEN 1 ELSE 0 END')->orderBy('target_date')->orderBy('id');
        else $query->orderBy('sequence')->orderBy('id');

        $goals = $query->get()->map(function (PmOperationGoal $goal) {
            $row = $this->presentGoal($goal);

            return $goal->archived_at ? array_merge($row, ['description' => null, 'source_notes' => null]) : $row;
        });
        if (!empty($filters['priority'])) {
            $goals = $goals->filter(fn ($goal) => $goal['effective_priority'] === $filters['priority'] || $goal['priority'] === $filters['priority'])->values();
        }
        if (($filters['sort'] ?? null) === 'priority') {
            $rank = ['urgent' => 5, 'high' => 4, 'medium' => 3, 'normal' => 2, 'low' => 1, 'unscheduled' => 0];
            $goals = $goals->sortByDesc(fn ($goal) => $rank[$goal['effective_priority']] ?? 0)->values();
        }

        return response()->json(['goals' => $goals]);
    }

    public function reorderGoals(Request $request): JsonResponse
    {
        $ids = $request->validate(['ids' => 'required|array|min:1|max:500', 'ids.*' => 'integer|distinct'])['ids'];

        DB::transaction(function () use ($ids) {
            $all = PmOperationGoal::query()->lockForUpdate()->orderBy('sequence')->orderBy('id')->get(['id']);
            $moving = array_flip(array_map('intval', $ids));
            abort_if($all->whereIn('id', $ids)->count() !== count($ids), 409, 'The goals changed somewhere else. Refresh and try again.');
            $next = 0;
            foreach ($all->values() as $position => $goal) {
                $id = isset($moving[$goal->id]) ? (int) $ids[$next++] : $goal->id;
                PmOperationGoal::query()->whereKey($id)->update(['sequence' => $position]);
            }
        });

        return response()->json(['ok' => true]);
    }

    public function storeGoal(Request $request): JsonResponse
    {
        $data = $this->validateGoal($request);
        $data['sequence'] = $data['sequence'] ?? ((int) PmOperationGoal::query()->max('sequence') + 1);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        $goal = PmOperationGoal::create($data)->fresh()->load('business:id,name,slug');

        return response()->json(['goal' => $this->presentGoal($goal)], 201);
    }

    public function updateGoal(Request $request, PmOperationGoal $goal): JsonResponse
    {
        $data = $this->validateGoal($request, true);
        $data['updated_by'] = $request->user()?->id;
        $goal->fill($data)->save();

        return response()->json(['goal' => $this->presentGoal($goal->fresh()->load('business:id,name,slug'))]);
    }

    public function deleteGoal(PmOperationGoal $goal): JsonResponse
    {
        abort_if($goal->plans()->exists() || $goal->linkedPlans()->exists(), 422, 'This goal is linked to a plan. Unlink it before deleting the goal.');
        $goal->delete();

        return response()->json(['deleted' => true]);
    }

    public function plans(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'q' => 'nullable|string|max:200',
            'business_id' => 'nullable|integer',
            'status' => ['nullable', Rule::in(self::PLAN_STATUSES)],
            'priority' => ['nullable', Rule::in(self::PRIORITIES)],
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d',
        ]);
        MilestoneSync::run();
        PlanCompletion::run();
        $query = PmOperationPlan::query()->with(['business:id,name,slug', 'goal:id,title,description,target_date', 'linkedGoals:id,title', 'roadmapItems.taskCard']);
        if (!empty($filters['q'])) {
            $term = trim($filters['q']);
            $query->where(fn ($q) => $q->where('title', 'like', "%{$term}%")->orWhere('objective', 'like', "%{$term}%")->orWhere('background', 'like', "%{$term}%"));
        }
        if (!empty($filters['business_id'])) $query->where('business_id', $filters['business_id']);
        if (!empty($filters['status'])) $query->where('status', $filters['status']);
        if (!empty($filters['from'])) $query->whereDate('updated_at', '>=', $filters['from']);
        if (!empty($filters['to'])) $query->whereDate('updated_at', '<=', $filters['to']);
        // Archived plans are still sent, as light rows, because progress, budget and hours are worked out from them.
        $rows = $query->orderBy('sequence')->orderBy('id')->get();
        $rows->whereNull('archived_at')->load('revisions');
        $plans = $rows->map(fn (PmOperationPlan $plan) => $plan->archived_at ? $this->presentStub($plan) : $this->presentPlan($plan));
        if (!empty($filters['priority'])) $plans = $plans->filter(fn ($plan) => $plan['priority'] === $filters['priority'] || $plan['effective_priority'] === $filters['priority'])->values();

        return response()->json(['plans' => $plans]);
    }

    public function reorderPlans(Request $request): JsonResponse
    {
        $ids = $request->validate(['ids' => 'required|array|min:1|max:500', 'ids.*' => 'integer|distinct'])['ids'];

        DB::transaction(function () use ($ids) {
            $all = PmOperationPlan::query()->lockForUpdate()->orderBy('sequence')->orderBy('id')->get(['id']);
            $moving = array_flip(array_map('intval', $ids));
            abort_if($all->whereIn('id', $ids)->count() !== count($ids), 409, 'The plans changed somewhere else. Refresh and try again.');
            $next = 0;
            foreach ($all->values() as $position => $plan) {
                $id = isset($moving[$plan->id]) ? (int) $ids[$next++] : $plan->id;
                PmOperationPlan::query()->whereKey($id)->update(['sequence' => $position]);
            }
        });

        return response()->json(['ok' => true]);
    }

    public function storePlan(Request $request): JsonResponse
    {
        $data = $this->validatePlan($request);
        $data['sequence'] = $data['sequence'] ?? ((int) PmOperationPlan::query()->max('sequence') + 1);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        // fresh(): status and priority are database defaults, which create() alone does not return.
        $goalIds = $data['goal_ids'] ?? [];
        unset($data['goal_ids']);
        $plan = PmOperationPlan::create($data);
        if ($goalIds) $plan->linkedGoals()->sync(array_fill_keys($goalIds, ['is_primary' => false]));
        $plan = $plan->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'linkedGoals:id,title', 'roadmapItems.taskCard', 'revisions']);

        return response()->json(['plan' => $this->presentPlan($plan)], 201);
    }

    public function updatePlan(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_if(in_array($plan->status, ['archived', 'rejected'], true), 422, 'Archived or rejected plans cannot be edited. Duplicate the plan to continue.');
        $data = $this->validatePlan($request, true);
        $goalIds = $data['goal_ids'] ?? null;
        unset($data['goal_ids']);

        DB::transaction(function () use ($request, $plan, $data, $goalIds) {
            if ($plan->submitted_at && in_array($plan->status, ['submitted_for_approval', 'changes_requested', 'approved', 'in_progress'], true)) {
                $this->recordRevision($plan, 'edited_after_submission', 'Saved edits to a previously submitted plan', $request->user()?->id);
            }
            $data['updated_by'] = $request->user()?->id;
            $plan->fill($data)->save();
            if ($goalIds !== null) $plan->linkedGoals()->sync(array_fill_keys($goalIds, ['is_primary' => false]));
        });

        return response()->json(['plan' => $this->presentPlan($plan->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'revisions']))]);
    }

    public function transitionPlan(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $data = $request->validate([
            'status' => ['required', Rule::in(self::PLAN_STATUSES)],
            'boss_feedback' => 'nullable|string|max:10000',
            'approval_notes' => 'nullable|string|max:10000',
            'change_reason' => 'nullable|string|max:2000',
        ]);
        $next = $data['status'];
        $allowed = [
            'draft' => ['submitted_for_approval'],
            'submitted_for_approval' => ['changes_requested', 'approved', 'rejected', 'draft'],
            'changes_requested' => ['submitted_for_approval'],
            'approved' => ['in_progress'],
            'rejected' => [],
            'in_progress' => ['completed'],
            'completed' => [],
            'archived' => [],
        ];
        $this->abortIfArchived($plan);
        abort_unless(in_array($next, $allowed[$plan->status] ?? [], true), 422, 'That plan status transition is not allowed.');

        DB::transaction(function () use ($request, $plan, $data, $next) {
            if ($next === 'submitted_for_approval') {
                $plan->status = $next;
                $plan->submitted_at = now();
                $this->recordRevision($plan, 'submitted', $data['change_reason'] ?? 'Submitted for boss review', $request->user()?->id);
            }
            if (in_array($next, ['approved', 'rejected', 'changes_requested'], true)) {
                $plan->reviewed_at = now();
            }
            if (array_key_exists('boss_feedback', $data)) $plan->boss_comments = $data['boss_feedback'];
            if (array_key_exists('approval_notes', $data)) $plan->approval_notes = $data['approval_notes'];
            $plan->status = $next;
            $plan->updated_by = $request->user()?->id;
            $plan->save();
        });

        return response()->json(['plan' => $this->presentPlan($plan->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'revisions']))]);
    }

    public function roadmapItems(PmOperationPlan $plan): JsonResponse
    {
        MilestoneSync::run();
        PlanCompletion::run();
        return response()->json(['items' => $plan->roadmapItems()->with('taskCard')->orderBy('sequence')->orderBy('id')->get()->map(fn (PmRoadmapItem $item) => $this->presentRoadmapItem($item))]);
    }

    public function storeRoadmapItem(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_if(in_array($plan->status, ['archived', 'rejected'], true), 422, 'This plan cannot be edited.');
        $data = $this->validateRoadmapItem($request);
        // Same title apart from case, spacing and punctuation is the same task.
        $key = fn (string $title) => trim(preg_replace('/[^\p{L}\p{N}]+/u', ' ', mb_strtolower($title)));
        abort_if($plan->roadmapItems()->pluck('title')->contains(fn ($title) => $key($title) === $key($data['title'])), 422, 'This plan already has a task with that title.');
        $data['plan_id'] = $plan->id;
        $data['sequence'] = $data['sequence'] ?? ((int) $plan->roadmapItems()->max('sequence') + 1);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        $item = PmRoadmapItem::create($data)->load('taskCard');
        return response()->json(['item' => $this->presentRoadmapItem($item)], 201);
    }

    public function updateRoadmapItem(Request $request, PmOperationPlan $plan, PmRoadmapItem $item): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_unless((int) $item->plan_id === (int) $plan->id, 404);
        abort_if(in_array($plan->status, ['archived', 'rejected'], true), 422, 'This plan cannot be edited.');
        $data = $this->validateRoadmapItem($request, true);
        $data['updated_by'] = $request->user()?->id;
        $item->fill($data)->save();
        $this->updateRoadmapCopies($item, array_keys($data));
        return response()->json(['item' => $this->presentRoadmapItem($item->fresh()->load('taskCard'))]);
    }

    public function deleteRoadmapItem(PmOperationPlan $plan, PmRoadmapItem $item): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_unless((int) $item->plan_id === (int) $plan->id, 404);
        abort_if(in_array($plan->status, ['archived', 'rejected'], true), 422, 'This plan cannot be edited.');
        $item->delete();
        $this->forgetRoadmapLinks([(int) $item->id]);
        return response()->json(['deleted' => true]);
    }

    /** Plan manager tasks that were copied from a deleted milestone must not keep pointing at it. */
    private function forgetRoadmapLinks(array $itemIds): void
    {
        if (! $itemIds) return;
        DB::transaction(function () use ($itemIds) {
            $row = PmPlanWorkspace::query()->lockForUpdate()->first();
            if (! $row) return;
            $doc = $row->data;
            $changed = false;
            foreach ($doc['tasks'] ?? [] as $i => $task) {
                if (! empty($task['roadmap_item_id']) && in_array((int) $task['roadmap_item_id'], $itemIds, true)) {
                    unset($doc['tasks'][$i]['roadmap_item_id']);
                    $changed = true;
                }
            }
            if ($changed) $row->update(['data' => $doc, 'revision' => $row->revision + 1]);
        });
    }

    /**
     * Keeps the Plan manager copy of an edited milestone in step until it is sent. After that Taskmandu owns it.
     * Only the fields that were saved are copied.
     */
    private function updateRoadmapCopies(PmRoadmapItem $item, array $changed): void
    {
        if (! array_intersect($changed, ['title', 'description', 'target_date', 'task_details', 'success_measure'])) return;

        DB::transaction(function () use ($item, $changed) {
            $row = PmPlanWorkspace::query()->lockForUpdate()->first();
            if (! $row) return;
            $doc = $row->data;
            $details = $item->task_details ?? [];
            $dirty = false;

            foreach ($doc['tasks'] ?? [] as $i => $task) {
                if ((int) ($task['roadmap_item_id'] ?? 0) !== $item->id || ! empty($task['tmid'])) continue;
                $before = $task;

                if (in_array('title', $changed, true)) $task['title'] = $item->title;
                if (array_intersect($changed, ['description', 'success_measure', 'task_details'])) {
                    $task['desc'] = trim(implode("\n\n", array_filter([
                        $item->description,
                        $item->success_measure ? "Success measure: {$item->success_measure}" : null,
                        ! empty($details['dependencies']) ? "Dependencies: {$details['dependencies']}" : null,
                        ! empty($details['notes']) ? "Notes: {$details['notes']}" : null,
                    ])));
                }
                if (array_intersect($changed, ['target_date', 'task_details'])) {
                    $task['due'] = (string) ($details['due_date'] ?? $item->target_date?->toDateString() ?? '');
                }
                if (in_array('task_details', $changed, true)) {
                    if (! empty($details['priority'])) $task['pri'] = $details['priority'];
                    $owner = collect($doc['staff'] ?? [])->first(fn ($s) => (! empty($details['owner_id']) && ($s['employee_id'] ?? null) === $details['owner_id'])
                        || (! empty($details['owner_name']) && mb_strtolower((string) ($s['name'] ?? '')) === mb_strtolower($details['owner_name'])));
                    if ($owner) $task['who'] = (string) $owner['id'];
                    $task['subs'] = $this->scaledHours($task['subs'] ?? [], (float) ($details['estimate_hours'] ?? 0));
                }

                if ($task !== $before) {
                    $doc['tasks'][$i] = $task;
                    $dirty = true;
                }
            }

            if ($dirty) $row->update(['data' => $doc, 'revision' => $row->revision + 1]);
        });
    }

    /** New total for a task, keeping the split between its subtasks. No estimate leaves them as they are. */
    private function scaledHours(array $subs, float $hours): array
    {
        $total = array_sum(array_map(fn ($s) => (float) ($s['hrs'] ?? 0), $subs));
        if ($hours <= 0 || abs($total - $hours) < 0.01) return $subs;
        foreach ($subs as $i => $sub) {
            $subs[$i]['hrs'] = $total > 0 ? round((float) ($sub['hrs'] ?? 0) * $hours / $total, 2) : ($i === 0 ? $hours : 0);
        }

        return $subs;
    }

    private function validateRoadmapItem(Request $request, bool $partial = false): array
    {
        return $request->validate([
            'goal_id' => 'sometimes|nullable|integer|exists:pm_operation_goals,id',
            'title' => ($partial ? 'sometimes|' : '').'required|string|max:200',
            'description' => 'sometimes|nullable|string|max:12000',
            'item_type' => ['sometimes', Rule::in(['milestone', 'deliverable', 'decision', 'review'])],
            'sequence' => 'sometimes|integer|min:0|max:10000',
            'start_date' => 'sometimes|nullable|date_format:Y-m-d',
            'target_date' => 'sometimes|nullable|date_format:Y-m-d',
            'status' => ['sometimes', Rule::in(['planned', 'in_progress', 'completed', 'blocked', 'cancelled'])],
            'success_measure' => 'sometimes|nullable|string|max:12000',
            'task_card_id' => 'sometimes|nullable|integer|exists:pm_cards,id',
            'task_details' => 'sometimes|nullable|array',
            'task_details.owner_id' => 'nullable|string|max:100',
            'task_details.owner_name' => 'nullable|string|max:160',
            'task_details.project_id' => 'nullable|string|max:100',
            'task_details.project_name' => 'nullable|string|max:200',
            'task_details.priority' => ['nullable', Rule::in(['Low', 'Medium', 'High', 'Critical'])],
            'task_details.due_date' => 'nullable|date_format:Y-m-d',
            'task_details.estimate_hours' => 'nullable|numeric|min:0|max:1000',
            'task_details.dependencies' => 'nullable|string|max:2000',
            'task_details.notes' => 'nullable|string|max:3000',
            'task_details.subtasks' => 'nullable|array|max:50',
            'task_details.subtasks.*.title' => 'required|string|max:200',
            'task_details.subtasks.*.owner_id' => 'nullable|string|max:100',
            'task_details.subtasks.*.owner_name' => 'nullable|string|max:160',
            'task_details.subtasks.*.due_date' => 'nullable|date_format:Y-m-d',
        ]);
    }

    private function presentRoadmapItem(PmRoadmapItem $item): array
    {
        return [
            'id' => $item->id, 'plan_id' => $item->plan_id, 'goal_id' => $item->goal_id,
            'title' => $item->title, 'description' => $item->description, 'item_type' => $item->item_type,
            'sequence' => $item->sequence, 'start_date' => $item->start_date?->toDateString(),
            'target_date' => $item->target_date?->toDateString(), 'status' => $item->status,
            'success_measure' => $item->success_measure, 'task_details' => $item->task_details, 'task_card_id' => $item->task_card_id,
            'task' => $item->taskCard ? ['id' => $item->taskCard->id, 'task_id' => $item->taskCard->task_id, 'title' => $item->taskCard->title, 'status' => $item->taskCard->status, 'assignee' => $item->taskCard->assignee, 'estimated_hours' => (float) $item->taskCard->estimated_hours, 'project_name' => $item->taskCard->project_name, 'archived' => $item->taskCard->archived_at !== null, 'qa_passed' => isset(($this->qaPassed ??= PlanCompletion::passedIds())[$item->taskCard->external_id]), 'project_id' => $item->taskCard->project_id, 'task_id' => $item->taskCard->task_id, 'url' => $item->taskCard->url, 'in_review' => app(\App\Services\Pm\TaskQaInboxService::class)->triggerLabel($item->taskCard) !== null] : null,
        ];
    }

    /**
     * Ticks one checklist item or milestone. Kept apart from updatePlan so that
     * reporting progress on a submitted plan does not add a review revision.
     */
    public function tickPlan(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_if(in_array($plan->status, ['archived', 'rejected'], true), 422, 'Archived or rejected plans cannot be ticked.');
        $data = $request->validate([
            'kind' => ['required', Rule::in(['task', 'milestone'])],
            'index' => 'required|integer|min:0',
            'item' => 'required_if:kind,task|integer|min:0',
            'text' => 'required|string|max:5000',
            'done' => 'required|boolean',
        ]);
        $stale = 'This plan was changed somewhere else. Refresh and try again.';

        DB::transaction(function () use ($request, $plan, $data, $stale) {
            $row = PmOperationPlan::query()->lockForUpdate()->findOrFail($plan->id);
            if ($data['kind'] === 'milestone') {
                $timeline = $row->timeline ?? [];
                $i = $data['index'];
                abort_unless(trim($timeline[$i]['milestone'] ?? '') === trim($data['text']), 409, $stale);
                $timeline[$i]['done'] = (bool) $data['done'];
                $row->timeline = $timeline;
            } else {
                $tasks = $row->proposed_tasks ?? [];
                $i = $data['index'];
                abort_unless(isset($tasks[$i]), 409, $stale);
                $list = $this->checklistOf($tasks[$i]);
                $n = $data['item'];
                abort_unless(trim($list[$n]['text'] ?? '') === trim($data['text']), 409, $stale);
                $list[$n]['done'] = (bool) $data['done'];
                $tasks[$i]['checklist'] = $list;
                $row->proposed_tasks = $tasks;
            }
            $row->updated_by = $request->user()?->id;
            $row->save();
        });

        return response()->json(['plan' => $this->presentPlan($plan->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'revisions']))]);
    }

    /**
     * Link a Taskmandu task created from the standard global task composer to one strategy phase.
     * The phase checklist is intentionally untouched: strategy progress and delivery progress are separate.
     */
    public function linkPhaseTask(Request $request, PmOperationPlan $plan, int $phase): JsonResponse
    {
        $this->abortIfArchived($plan);
        abort_unless(in_array($plan->status, ['approved', 'in_progress'], true), 422, 'Approve the plan before dispatching development work.');
        $data = $request->validate([
            'task_id' => 'required|string|max:100',
            'card_id' => 'required|integer|exists:pm_cards,id',
        ]);
        $card = PmCard::query()->whereKey($data['card_id'])->where('task_id', $data['task_id'])->first();
        abort_unless($card, 422, 'The Taskmandu task record could not be matched. Refresh the task sync before linking.');

        DB::transaction(function () use ($request, $plan, $phase, $card) {
            $row = PmOperationPlan::query()->lockForUpdate()->findOrFail($plan->id);
            abort_unless(in_array($row->status, ['approved', 'in_progress'], true), 422, 'Approve the plan before dispatching development work.');
            $phases = $row->proposed_tasks ?? [];
            abort_unless(array_key_exists($phase, $phases), 404, 'That strategy phase no longer exists. Refresh the plan and try again.');

            $links = $phases[$phase]['task_links'] ?? [];
            $entry = ['task_id' => (string) $card->task_id, 'card_id' => (int) $card->id, 'title' => $card->title];
            $existing = collect($links)->search(fn ($link) => (string) ($link['task_id'] ?? '') === (string) $card->task_id);
            if ($existing === false) $links[] = $entry;
            else $links[$existing] = $entry;

            $phases[$phase]['task_links'] = array_values($links);
            $row->proposed_tasks = $phases;
            $row->updated_by = $request->user()?->id;
            $row->save();
        });

        return response()->json(['plan' => $this->presentPlan($plan->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'revisions']))]);
    }

    /** A task with no saved checklist uses its description lines, or its title. Must match checklistOf() in progress.ts. */
    private function checklistOf(array $task): array
    {
        if (!empty($task['checklist'])) return array_values($task['checklist']);
        $lines = array_map(fn ($line) => trim(preg_replace('/^[-*•]\s*/u', '', trim($line))), preg_split('/\R/u', (string) ($task['description'] ?? '')));
        $lines = array_values(array_filter($lines, fn ($line) => $line !== ''));

        return array_map(fn ($text) => ['text' => $text, 'done' => false], $lines ?: [trim((string) ($task['title'] ?? ''))]);
    }

    public function duplicatePlan(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $copy = $plan->replicate(['status', 'submitted_at', 'reviewed_at', 'archived_at']);
        $copy->title = $plan->title.' (Copy)';
        $copy->status = 'draft';
        // A copy starts with nothing ticked.
        $copy->proposed_tasks = array_map(function (array $task) {
            if (!empty($task['checklist'])) $task['checklist'] = array_map(fn ($item) => array_merge($item, ['done' => false]), $task['checklist']);
            // Duplicated strategies start with no links to existing live Taskmandu work.
            $task['task_links'] = [];
            return $task;
        }, $plan->proposed_tasks ?? []);
        $copy->timeline = array_map(fn (array $milestone) => array_merge($milestone, ['done' => false]), $plan->timeline ?? []);
        $copy->submitted_at = null;
        $copy->reviewed_at = null;
        $copy->archived_at = null;
        $copy->created_by = $request->user()?->id;
        $copy->updated_by = $request->user()?->id;
        DB::transaction(function () use ($plan, $copy) {
            $copy->save();
            $copy->linkedGoals()->sync($plan->linkedGoals()->pluck('pm_operation_goals.id')->mapWithKeys(fn ($id) => [$id => ['is_primary' => false]])->all());
            // The tasks of a plan are its roadmap items. The copy gets them fresh: not linked to any Taskmandu task, nothing done.
            foreach ($plan->roadmapItems()->orderBy('sequence')->orderBy('id')->get() as $item) {
                $new = $item->replicate(['task_card_id']);
                $new->plan_id = $copy->id;
                $new->task_card_id = null;
                $new->status = 'planned';
                $new->created_by = $copy->created_by;
                $new->updated_by = $copy->created_by;
                $new->save();
            }
        });

        return response()->json(['plan' => $this->presentPlan($copy->fresh()->load(['business:id,name,slug', 'goal:id,title,description,target_date', 'linkedGoals:id,title', 'roadmapItems.taskCard', 'revisions']))], 201);
    }

    public function deletePlan(PmOperationPlan $plan): JsonResponse
    {
        $ids = $plan->roadmapItems()->pluck('id')->all();
        $plan->delete();
        $this->forgetRoadmapLinks($ids);
        return response()->json(['deleted' => true]);
    }

    private function validateGoal(Request $request, bool $partial = false): array
    {
        $rules = [
            'business_id' => 'nullable|integer|exists:pm_businesses,id',
            'sequence' => 'sometimes|integer|min:0|max:100000',
            'title' => ($partial ? 'sometimes|' : '').'required|string|max:200',
            'description' => 'sometimes|nullable|string|max:12000',
            'goal_type' => ['sometimes', 'required', Rule::in(self::GOAL_TYPES)],
            'target_date' => 'sometimes|nullable|date_format:Y-m-d',
            'start_date' => 'sometimes|nullable|date_format:Y-m-d',
            'priority' => ['sometimes', Rule::in(self::PRIORITIES)],
            'status' => ['sometimes', Rule::in(self::GOAL_STATUSES)],
            'source_notes' => 'sometimes|nullable|string|max:10000',
            'budget' => 'sometimes|nullable|array:price,gst_included,margin_pct,other_costs,npr_per_aud',
            'budget.price' => 'required_with:budget|numeric|min:0|max:100000000',
            'budget.gst_included' => 'required_with:budget|boolean',
            'budget.margin_pct' => 'required_with:budget|numeric|min:0|max:100',
            'budget.other_costs' => 'nullable|numeric|min:0|max:100000000',
            'budget.npr_per_aud' => 'required_with:budget|numeric|gt:0|max:10000',
        ];
        $data = $request->validate($rules);
        if (isset($data['title'])) $data['title'] = trim($data['title']);
        if (!empty($data['start_date']) && !empty($data['target_date']) && $data['start_date'] > $data['target_date']) {
            abort(422, 'The start date must be on or before the target date.');
        }
        return $data;
    }

    private function validatePlan(Request $request, bool $partial = false): array
    {
        $rules = [
            'business_id' => 'sometimes|nullable|integer|exists:pm_businesses,id',
            'sequence' => 'sometimes|integer|min:0|max:100000',
            'goal_id' => 'sometimes|nullable|integer|exists:pm_operation_goals,id',
            'goal_ids' => 'sometimes|array|max:100',
            'goal_ids.*' => 'integer|distinct|exists:pm_operation_goals,id',
            'start_date' => 'sometimes|nullable|date_format:Y-m-d',
            'target_date' => 'sometimes|nullable|date_format:Y-m-d',
            'title' => ($partial ? 'sometimes|' : '').'required|string|max:200',
            'priority' => ['sometimes', Rule::in(self::PRIORITIES)],
            'objective' => 'sometimes|nullable|string|max:12000',
            'background' => 'sometimes|nullable|string|max:20000',
            'proposed_approach' => 'sometimes|nullable|string|max:30000',
            'proposed_tasks' => 'sometimes|array|max:100',
            'proposed_tasks.*.title' => 'required_with:proposed_tasks|string|max:200',
            'proposed_tasks.*.description' => 'nullable|string|max:5000',
            'proposed_tasks.*.responsible' => 'nullable|string|max:160',
            'proposed_tasks.*.due_date' => 'nullable|date_format:Y-m-d',
            'proposed_tasks.*.dependencies' => 'nullable|string|max:2000',
            'proposed_tasks.*.priority' => ['nullable', Rule::in(self::PRIORITIES)],
            'proposed_tasks.*.notes' => 'nullable|string|max:3000',
            'proposed_tasks.*.checklist' => 'sometimes|nullable|array|max:100',
            'proposed_tasks.*.checklist.*.text' => 'required|string|max:500',
            'proposed_tasks.*.checklist.*.done' => 'boolean',
            'proposed_tasks.*.work_suggestions' => 'sometimes|nullable|array|max:12',
            'proposed_tasks.*.work_suggestions.*.title' => 'required|string|max:200',
            'proposed_tasks.*.work_suggestions.*.description' => 'nullable|string|max:5000',
            'proposed_tasks.*.work_suggestions.*.priority' => ['nullable', Rule::in(self::PRIORITIES)],
            'proposed_tasks.*.work_suggestions.*.acceptance_criteria' => 'sometimes|nullable|array|max:20',
            'proposed_tasks.*.work_suggestions.*.acceptance_criteria.*' => 'string|max:500',
            'proposed_tasks.*.work_suggestions.*.dependencies' => 'nullable|string|max:2000',
            'proposed_tasks.*.task_links' => 'sometimes|nullable|array|max:50',
            'proposed_tasks.*.task_links.*.task_id' => 'required|string|max:100',
            'proposed_tasks.*.task_links.*.card_id' => 'required|integer|min:1',
            'proposed_tasks.*.task_links.*.title' => 'sometimes|nullable|string|max:200',
            'proposed_tasks.*.task_links.*.url' => 'sometimes|nullable|string|max:1000',
            'proposed_tasks.*.task_links.*.project_name' => 'sometimes|nullable|string|max:200',
            'proposed_tasks.*.task_links.*.status' => 'sometimes|nullable|string|max:100',
            'proposed_tasks.*.task_links.*.assignee' => 'sometimes|nullable|string|max:160',
            'proposed_tasks.*.task_links.*.due_at' => 'sometimes|nullable|date_format:Y-m-d',
            'timeline' => 'sometimes|array|max:100',
            'timeline.*.done' => 'sometimes|boolean',
            'timeline.*.milestone' => 'required_with:timeline|string|max:200',
            'timeline.*.date' => 'nullable|date_format:Y-m-d',
            'timeline.*.notes' => 'nullable|string|max:3000',
            'resource_requirements' => 'sometimes|nullable|string|max:20000',
            'expected_outcomes' => 'sometimes|nullable|string|max:20000',
            'risks' => 'sometimes|nullable|string|max:20000',
            'boss_comments' => 'sometimes|nullable|string|max:10000',
            'approval_notes' => 'sometimes|nullable|string|max:10000',
            'additional_notes' => 'sometimes|nullable|string|max:20000',
        ];
        $data = $request->validate($rules);
        if (isset($data['title'])) $data['title'] = trim($data['title']);
        if (!empty($data['start_date']) && !empty($data['target_date']) && $data['start_date'] > $data['target_date']) {
            abort(422, 'The plan start date must be on or before its target date.');
        }
        return $data;
    }

    private function recordRevision(PmOperationPlan $plan, string $event, ?string $reason, ?int $userId): void
    {
        $plan->loadMissing(['business:id,name', 'goal:id,title']);
        $snapshot = $plan->only([
            'business_id', 'goal_id', 'title', 'priority', 'status', 'objective', 'background',
            'proposed_approach', 'proposed_tasks', 'timeline', 'resource_requirements',
            'expected_outcomes', 'risks', 'boss_comments', 'approval_notes', 'additional_notes',
        ]);
        $next = ((int) PmOperationPlanRevision::query()->where('plan_id', $plan->id)->max('revision_number')) + 1;
        PmOperationPlanRevision::create([
            'plan_id' => $plan->id,
            'revision_number' => $next,
            'snapshot' => $snapshot,
            'event' => $event,
            'change_reason' => $reason,
            'created_by' => $userId,
        ]);
    }

    private function presentGoal(PmOperationGoal $goal): array
    {
        $date = $goal->target_date?->toDateString();
        $effective = $goal->priority === 'auto' ? $this->automaticPriority($date) : $goal->priority;
        return [
            'id' => $goal->id, 'sequence' => (int) $goal->sequence, 'business_id' => $goal->business_id,
            'business' => $goal->business ? ['id' => $goal->business->id, 'name' => $goal->business->name, 'slug' => $goal->business->slug] : null,
            'title' => $goal->title, 'description' => $goal->description, 'goal_type' => $goal->goal_type,
            'target_date' => $date, 'start_date' => $goal->start_date?->toDateString(),
            'priority' => $goal->priority, 'effective_priority' => $effective, 'status' => $goal->status,
            'source_notes' => $goal->source_notes, 'budget' => $goal->budget, 'archived_at' => $goal->archived_at?->toIso8601String(), 'created_at' => $goal->created_at?->toIso8601String(),
            'updated_at' => $goal->updated_at?->toIso8601String(),
        ];
    }

    /** Decorate saved Taskmandu IDs with the latest locally synced task state. */
    private function presentProposedTasks(array $phases): array
    {
        $ids = collect($phases)->flatMap(fn ($phase) => (array) ($phase['task_links'] ?? []))
            ->pluck('card_id')->filter()->map(fn ($id) => (int) $id)->unique()->values();
        $cards = $ids->isEmpty()
            ? collect()
            : PmCard::query()->whereIn('id', $ids)->get()->keyBy('id');

        return array_map(function (array $phase) use ($cards) {
            $phase['task_links'] = collect($phase['task_links'] ?? [])->map(function ($link) use ($cards) {
                $card = $cards->get((int) ($link['card_id'] ?? 0));
                return array_merge($link, [
                    'title' => $card?->title ?? ($link['title'] ?? 'Taskmandu task'),
                    'url' => $card?->url,
                    'project_name' => $card?->project_name,
                    'status' => $card?->status,
                    'assignee' => $card?->assignee,
                    'due_at' => $card?->due_at?->toDateString(),
                ]);
            })->values()->all();
            return $phase;
        }, $phases);
    }

    private function abortIfArchived(PmOperationPlan $plan): void
    {
        abort_if((bool) $plan->archived_at, 422, 'This plan is archived. Restore it first.');
    }

    public function archivePlan(PmOperationPlan $plan): JsonResponse
    {
        abort_if($plan->status === 'submitted_for_approval', 422, 'This plan is waiting for review. Record a decision first.');
        DB::table('pm_operation_plans')->where('id', $plan->id)->whereNull('archived_at')->update(['archived_at' => now()]);

        return response()->json(['ok' => true]);
    }

    public function restorePlan(PmOperationPlan $plan): JsonResponse
    {
        DB::transaction(function () use ($plan) {
            $change = ['archived_at' => null, 'restored_at' => now()];
            // Plans archived before archiving became a flag lost their status; they come back as drafts.
            if ($plan->status === 'archived') $change['status'] = 'draft';
            DB::table('pm_operation_plans')->where('id', $plan->id)->update($change);
            $goals = $plan->linkedGoals()->pluck('pm_operation_goals.id')->push($plan->goal_id)
                ->merge($plan->roadmapItems()->pluck('goal_id'))->filter()->unique();
            DB::table('pm_operation_goals')->whereIn('id', $goals)->whereNotNull('archived_at')->update(['archived_at' => null, 'restored_at' => now()]);
        });

        return response()->json(['ok' => true]);
    }

    public function archiveGoal(PmOperationGoal $goal, ArchiveService $archive): JsonResponse
    {
        abort_if(in_array($goal->id, $archive->goalsInUse()), 422, 'Archive the plans under this goal first.');
        DB::table('pm_operation_goals')->where('id', $goal->id)->whereNull('archived_at')->update(['archived_at' => now()]);

        return response()->json(['ok' => true]);
    }

    public function restoreGoal(PmOperationGoal $goal): JsonResponse
    {
        DB::table('pm_operation_goals')->where('id', $goal->id)->update(['archived_at' => null, 'restored_at' => now()]);

        return response()->json(['ok' => true]);
    }

    public function archiveCompletedOperations(ArchiveService $archive): JsonResponse
    {
        return response()->json($archive->archiveOperations(null));
    }

    /** Full details of archived plans (50 a page) and goals, loaded only when asked for. */
    public function archived(Request $request): JsonResponse
    {
        $data = $request->validate(['q' => 'nullable|string|max:100', 'page' => 'nullable|integer|min:1']);
        $query = PmOperationPlan::query()->whereNotNull('archived_at')
            ->with(['business:id,name,slug', 'goal:id,title,description,target_date', 'linkedGoals:id,title', 'roadmapItems.taskCard', 'revisions']);
        $goals = PmOperationGoal::query()->whereNotNull('archived_at')->with('business:id,name,slug');
        if (! empty($data['q'])) {
            $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($data['q'])).'%';
            $match = fn ($q, array $columns) => collect($columns)->each(fn ($c) => $q->orWhereRaw("lower({$c}) like ? escape '!'", [$like]));
            $query->where(function ($q) use ($match) {
                $match($q, ['title', 'objective', 'background']);
                $q->orWhereHas('roadmapItems', fn ($items) => $items->where(fn ($w) => $match($w, ['title', 'description'])));
            });
            $goals->where(fn ($q) => $match($q, ['title', 'description']));
        }
        $page = $query->orderByDesc('archived_at')->orderByDesc('id')->paginate(50);

        return response()->json([
            'plans' => collect($page->items())->map(fn (PmOperationPlan $plan) => $this->presentPlan($plan))->values(),
            'goals' => $goals->get()->map(fn (PmOperationGoal $goal) => $this->presentGoal($goal))->values(),
            'total' => $page->total(), 'more' => $page->hasMorePages(),
        ]);
    }

    /** An archived plan without its text and history. Keeps everything that is counted. */
    private function presentStub(PmOperationPlan $plan): array
    {
        $plan->setRelation('revisions', $plan->newCollection());
        $row = $this->presentPlan($plan);
        foreach (['objective', 'background', 'proposed_approach', 'expected_outcomes', 'resource_requirements', 'risks', 'boss_comments', 'approval_notes', 'additional_notes'] as $field) {
            $row[$field] = null;
        }
        if ($row['goal']) $row['goal']['description'] = null;
        $row['proposed_tasks'] = array_map(fn (array $task) => [
            'title' => $task['title'] ?? '', 'description' => '', 'due_date' => $task['due_date'] ?? null, 'checklist' => $this->checklistOf($task),
        ], $row['proposed_tasks']);
        $row['roadmap_items'] = collect($row['roadmap_items'])->map(function (array $item) {
            $details = $item['task_details'] ? array_diff_key($item['task_details'], array_flip(['dependencies', 'notes', 'subtasks'])) : $item['task_details'];

            return array_merge($item, ['description' => null, 'success_measure' => null, 'task_details' => $details]);
        })->values();

        return $row;
    }

    private function presentPlan(PmOperationPlan $plan): array
    {
        $target = $plan->goal?->target_date?->toDateString();
        $effective = $plan->priority === 'auto' ? $this->automaticPriority($target) : $plan->priority;
        return [
            'id' => $plan->id, 'sequence' => (int) $plan->sequence, 'business_id' => $plan->business_id,
            'business' => $plan->business ? ['id' => $plan->business->id, 'name' => $plan->business->name, 'slug' => $plan->business->slug] : null,
            'goal_id' => $plan->goal_id, 'goal_ids' => $plan->linkedGoals?->pluck('id')->map(fn ($id) => (int) $id)->values() ?? collect(), 'linked_goals' => $plan->linkedGoals?->map(fn ($goal) => ['id' => $goal->id, 'title' => $goal->title])->values() ?? collect(), 'goal' => $plan->goal ? ['id' => $plan->goal->id, 'title' => $plan->goal->title, 'description' => $plan->goal->description, 'target_date' => $target] : null,
            'title' => $plan->title, 'start_date' => $plan->start_date?->toDateString(), 'target_date' => $plan->target_date?->toDateString(), 'priority' => $plan->priority, 'effective_priority' => $effective,
            'status' => $plan->status, 'objective' => $plan->objective, 'background' => $plan->background,
            'proposed_approach' => $plan->proposed_approach, 'proposed_tasks' => $this->presentProposedTasks($plan->proposed_tasks ?? []),
            'timeline' => $plan->timeline ?? [], 'roadmap_items' => $plan->roadmapItems?->map(fn (PmRoadmapItem $item) => $this->presentRoadmapItem($item))->values() ?? collect(), 'resource_requirements' => $plan->resource_requirements,
            'expected_outcomes' => $plan->expected_outcomes, 'risks' => $plan->risks,
            'boss_comments' => $plan->boss_comments, 'approval_notes' => $plan->approval_notes,
            'additional_notes' => $plan->additional_notes, 'submitted_at' => $plan->submitted_at?->toIso8601String(),
            'reviewed_at' => $plan->reviewed_at?->toIso8601String(), 'archived_at' => $plan->archived_at?->toIso8601String(),
            'revision_count' => $plan->revisions?->count() ?? 0,
            'revisions' => ($plan->revisions ?? collect())->map(fn ($revision) => [
                'id' => $revision->id, 'revision_number' => $revision->revision_number, 'event' => $revision->event,
                'change_reason' => $revision->change_reason, 'snapshot' => $revision->snapshot,
                'created_at' => $revision->created_at?->toIso8601String(),
            ])->values(),
            'created_at' => $plan->created_at?->toIso8601String(), 'updated_at' => $plan->updated_at?->toIso8601String(),
        ];
    }

    private function automaticPriority(?string $date): string
    {
        if (!$date) return 'unscheduled';
        $today = now()->startOfDay();
        $target = Carbon::parse($date)->startOfDay();
        if ($target->lt($today)) return 'urgent';
        $days = $today->diffInDays($target);
        $highDays = max(0, (int) config('pm_operations.priority_high_within_days', 3));
        $mediumDays = max($highDays, (int) config('pm_operations.priority_medium_within_days', 7));
        if ($days <= $highDays) return 'high';
        if ($days <= $mediumDays) return 'medium';
        return 'normal';
    }
}
