<?php

namespace App\Http\Controllers;

use App\Models\PmOperationPlan;
use App\Models\PmPlanWorkspace;
use App\Models\PmRoadmapItem;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Execution order of roadmap milestones, and copying milestones into the Plan manager's weekly plan. */
class PmRoadmapController extends Controller
{
    /** The given milestones swap places among the positions they already hold, so a filtered list cannot move hidden ones. */
    public function reorder(Request $request, PmOperationPlan $plan): JsonResponse
    {
        abort_if($plan->archived_at || in_array($plan->status, ['archived', 'rejected'], true), 422, 'This plan cannot be edited.');
        $ids = $request->validate(['ids' => 'required|array|min:1|max:500', 'ids.*' => 'integer|distinct'])['ids'];

        DB::transaction(function () use ($plan, $ids) {
            $all = $plan->roadmapItems()->lockForUpdate()->orderBy('sequence')->orderBy('id')->get();
            $moving = array_flip($ids);
            abort_if($all->whereIn('id', $ids)->count() !== count($ids), 409, 'This plan was changed somewhere else. Refresh and try again.');
            $next = 0;
            foreach ($all->values() as $position => $item) {
                $id = isset($moving[$item->id]) ? (int) $ids[$next++] : $item->id;
                PmRoadmapItem::query()->whereKey($id)->update(['sequence' => $position]);
            }
        });

        return response()->json(['ok' => true]);
    }

    public function weeks(): JsonResponse
    {
        return response()->json($this->present(PmPlanWorkspace::current()->data));
    }

    /**
     * Copies milestones into the Plan manager as tasks, in the order sent. Nothing goes to Taskmandu here.
     * A milestone that is already there is skipped, so pressing twice never doubles it.
     */
    public function addToWeek(Request $request): JsonResponse
    {
        $data = $request->validate([
            'week_id' => 'nullable|integer',
            'new_week_start' => 'nullable|date_format:Y-m-d',
            'items' => 'required|array|min:1|max:100',
            'items.*.id' => 'required|integer|distinct',
            'items.*.who' => 'nullable|string|max:100',
            'items.*.project_id' => 'nullable|string|max:100',
            'items.*.project_name' => 'nullable|string|max:200',
            'items.*.priority' => 'nullable|in:Low,Medium,High,Critical',
        ]);
        PmPlanWorkspace::current();

        $result = DB::transaction(function () use ($data) {
            $row = PmPlanWorkspace::query()->lockForUpdate()->firstOrFail();
            $doc = $row->data;
            $milestones = PmRoadmapItem::query()->with('taskCard')->whereIn('id', array_column($data['items'], 'id'))->get()->keyBy('id');

            $week = null;
            if (! empty($data['week_id'])) {
                $week = collect($doc['plans'])->search(fn ($p) => (int) $p['id'] === (int) $data['week_id'] && ($p['status'] ?? 'draft') === 'draft');
                abort_if($week === false, 422, 'That week is no longer a draft. Pick another one.');
            } elseif (! empty($data['new_week_start'])) {
                $start = Carbon::parse($data['new_week_start']);
                $doc['plans'][] = ['id' => $doc['nid']++, 'name' => 'New week', 'start' => $start->toDateString(), 'end' => $start->copy()->addDays(5)->toDateString(), 'notes' => '', 'tids' => [], 'base' => [], 'status' => 'draft'];
                $week = count($doc['plans']) - 1;
            }

            $added = 0;
            $skipped = [];
            foreach ($data['items'] as $wanted) {
                $m = $milestones->get($wanted['id']);
                if (! $m) {
                    continue;
                }
                $card = $m->taskCard;
                $held = collect($doc['tasks'])->first(fn ($t) => (int) ($t['roadmap_item_id'] ?? 0) === $m->id
                    || ($card && (string) ($t['tmid'] ?? '') === (string) $card->task_id));
                if ($held) {
                    // Already a task: only place it in the chosen week if no open week holds it.
                    $placed = collect($doc['plans'])->contains(fn ($p) => ($p['status'] ?? '') !== 'closed' && in_array($held['id'], $p['tids'] ?? []));
                    if ($week !== null && ! $placed) {
                        $doc['plans'][$week]['tids'][] = $held['id'];
                        $added++;
                    } else {
                        $skipped[] = "{$m->title}: already in the weekly plan";
                    }

                    continue;
                }

                $projectId = $wanted['project_id'] ?? null;
                $projectName = trim((string) ($wanted['project_name'] ?? ''));
                if (! $projectId && $projectName === '') {
                    $skipped[] = "{$m->title}: choose a project (edit the milestone)";

                    continue;
                }
                $project = collect($doc['projects'])->first(fn ($p) => ($projectId && ($p['taskmandu_project_id'] ?? null) === $projectId)
                    || ($projectName !== '' && mb_strtolower(trim((string) ($p['name'] ?? ''))) === mb_strtolower($projectName)));
                if (! $project) {
                    $project = ['id' => $doc['nid']++, 'taskmandu_project_id' => $projectId, 'name' => $projectName ?: 'Project', 'to' => 'Management', 'sum' => '', 'terms' => '', 'budget' => 0, 'svc' => '', 'rev' => 0, 'exp' => 0, 'month' => '', 'days' => 0, 'kind' => 'internal'];
                    $doc['projects'][] = $project;
                }

                $details = $m->task_details ?? [];
                $titles = array_values(array_filter(array_column($details['subtasks'] ?? [], 'title'))) ?: [$m->title];
                $taskId = $doc['nid']++;
                $subs = [];
                foreach ($titles as $i => $title) {
                    $subs[] = ['id' => $doc['nid']++, 'phase' => 'Build', 'title' => $title, 'hrs' => $i === 0 ? (float) ($details['estimate_hours'] ?? 0) : 0, 'act' => ''];
                }
                $task = [
                    'id' => $taskId, 'pid' => $project['id'], 'title' => $m->title,
                    'desc' => trim(implode("\n\n", array_filter([
                        $m->description,
                        $m->success_measure ? "Success measure: {$m->success_measure}" : null,
                        ! empty($details['dependencies']) ? "Dependencies: {$details['dependencies']}" : null,
                        ! empty($details['notes']) ? "Notes: {$details['notes']}" : null,
                    ]))),
                    'who' => (string) ($wanted['who'] ?? ''), 'due' => (string) ($details['due_date'] ?? $m->target_date?->toDateString() ?? ''),
                    'pri' => $wanted['priority'] ?? 'Medium', 'st' => 'todo', 'doneOn' => '', 'subs' => $subs, 'roadmap_item_id' => $m->id,
                ];
                if ($card?->task_id) {
                    $task += ['imported' => true, 'tmid' => (string) $card->task_id, 'sent_at' => now()->toIso8601String()];
                }
                $doc['tasks'][] = $task;
                if ($week !== null) {
                    $doc['plans'][$week]['tids'][] = $taskId;
                }
                $added++;
            }

            if ($added) {
                $row->update(['data' => $doc, 'revision' => $row->revision + 1]);
            }

            return ['added' => $added, 'skipped' => $skipped, 'doc' => $added ? $doc : $row->data];
        });

        return response()->json(['added' => $result['added'], 'skipped' => $result['skipped']] + $this->present($result['doc']));
    }

    /** Draft weeks to pick from, and which milestones already have a task in the Plan manager. */
    private function present(array $doc): array
    {
        $plans = collect($doc['plans'] ?? []);
        $items = [];
        foreach ($doc['tasks'] ?? [] as $t) {
            if (empty($t['roadmap_item_id'])) {
                continue;
            }
            $week = $plans->first(fn ($p) => ($p['status'] ?? '') !== 'closed' && in_array($t['id'], $p['tids'] ?? []));
            $items[$t['roadmap_item_id']] = ['week' => $week ? trim(($week['name'] ?? 'Week').' · '.($week['start'] ?? '')) : null, 'sent' => ! empty($t['tmid'])];
        }

        return [
            'weeks' => $plans->where('status', 'draft')->sortBy('start')->map(fn ($p) => ['id' => $p['id'], 'name' => (string) ($p['name'] ?? 'Week'), 'start' => (string) ($p['start'] ?? '')])->values(),
            'starts' => $plans->pluck('start')->filter()->values(),
            'items' => (object) $items,
        ];
    }
}
