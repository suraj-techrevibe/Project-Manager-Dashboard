<?php

namespace App\Http\Controllers;

use App\Models\PmBusiness;
use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\PmBusinessProjectLink;
use App\Models\PmIntake;
use App\Models\PmIntakeTaskLink;
use App\Services\Pm\IntakeFitService;
use App\Services\Pm\TaskmanduSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class PmOperationsController extends Controller
{
    private const REQUEST_STATUSES = [
        'received',
        'needs_clarification',
        'in_review',
        'approved',
        'rejected',
        'deferred',
        'planned',
    ];

    private const IDEA_STATUSES = [
        'captured',
        'under_review',
        'accepted',
        'rejected',
        'deferred',
        'planned',
    ];

    public function businesses(TaskmanduSync $taskmanduSync): JsonResponse
    {
        // Taskmandu projects are the source of truth for business options.
        // Do not filter by status: active, completed and archived projects all belong here.
        $projects = $taskmanduSync->listProjects();
        $projectIds = [];

        DB::transaction(function () use ($projects, &$projectIds) {
            foreach ($projects as $project) {
                $projectId = (string) ($project['_id'] ?? '');
                $projectName = trim((string) ($project['name'] ?? ''));

                if (! preg_match('/^[0-9a-fA-F]{24}$/', $projectId) || $projectName === '') {
                    continue;
                }

                $projectIds[] = $projectId;
                $link = PmBusinessProjectLink::query()
                    ->where('taskmandu_project_id', $projectId)
                    ->first();

                if ($link) {
                    // Keep the existing business ID so Goals, Plans and historical
                    // records retain their foreign-key relationships.
                    $link->update(['taskmandu_project_name' => $projectName]);
                    continue;
                }

                $baseName = mb_substr($projectName, 0, 160);
                $businessName = $baseName;
                $suffix = 2;
                while (PmBusiness::query()->where('name', $businessName)->exists()) {
                    $tail = ' ('.$suffix++.')';
                    $businessName = mb_substr($baseName, 0, 160 - mb_strlen($tail)).$tail;
                }

                $baseSlug = Str::slug($projectName) ?: 'project';
                $slug = mb_substr($baseSlug, 0, 180);
                $slugSuffix = 2;
                while (PmBusiness::query()->where('slug', $slug)->exists()) {
                    $tail = '-'.$slugSuffix++;
                    $slug = mb_substr($baseSlug, 0, 180 - mb_strlen($tail)).$tail;
                }

                $business = PmBusiness::create([
                    'name' => $businessName,
                    'slug' => $slug,
                    'description' => null,
                    'status' => 'active',
                ]);

                $business->projectLinks()->create([
                    'taskmandu_project_id' => $projectId,
                    'taskmandu_project_name' => $projectName,
                    'is_primary' => true,
                ]);
            }
        });

        $projectIds = array_values(array_unique($projectIds));
        $businesses = PmBusiness::query()
            // Taskmandu projects, plus businesses added by hand here (they have no project).
            ->where(fn ($query) => $query
                ->whereHas('projectLinks', fn ($links) => $links->whereIn('taskmandu_project_id', $projectIds ?: ['__none__']))
                ->orWhere(fn ($own) => $own->whereNotNull('created_by')->whereDoesntHave('projectLinks')))
            ->with('projectLinks')
            ->orderBy('name')
            ->get()
            ->map(fn (PmBusiness $business) => $this->presentBusiness($business));

        return response()->json(['businesses' => $businesses]);
    }

    public function storeBusiness(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => 'required|string|max:160|unique:pm_businesses,name',
            'description' => 'nullable|string|max:3000',
            'status' => ['sometimes', Rule::in(['active', 'paused'])],
        ]);

        $base = Str::slug($data['name']) ?: 'business';
        $slug = $base;
        $suffix = 2;

        while (PmBusiness::query()->where('slug', $slug)->exists()) {
            $slug = $base.'-'.$suffix++;
        }

        $business = PmBusiness::create([
            'name' => trim($data['name']),
            'slug' => $slug,
            'description' => $data['description'] ?? null,
            'status' => $data['status'] ?? 'active',
            'created_by' => $request->user()?->id,
        ]);

        return response()->json(['business' => $this->presentBusiness($business->load('projectLinks'))], 201);
    }

    public function updateBusiness(Request $request, PmBusiness $business): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:160', Rule::unique('pm_businesses', 'name')->ignore($business->id)],
            'description' => 'sometimes|nullable|string|max:3000',
            'status' => ['sometimes', Rule::in(['active', 'paused'])],
        ]);

        $business->fill($data)->save();

        return response()->json(['business' => $this->presentBusiness($business->fresh()->load('projectLinks'))]);
    }

    public function destroyBusiness(PmBusiness $business): JsonResponse
    {
        abort_if($business->projectLinks()->exists(), 422, 'This business comes from a Taskmandu project and would come back on the next refresh. Pause it instead.');
        $used = PmOperationGoal::query()->where('business_id', $business->id)->exists()
            || PmOperationPlan::query()->where('business_id', $business->id)->exists()
            || $business->intakes()->exists();
        abort_if($used, 422, 'This business still has goals, plans or requests. Move or delete those first.');
        $business->delete();

        return response()->json(['deleted' => true]);
    }

    public function attachProject(Request $request, PmBusiness $business): JsonResponse
    {
        $data = $request->validate([
            'project_id' => ['required', 'regex:/^[0-9a-fA-F]{24}$/'],
            'project_name' => 'required|string|max:200',
            'is_primary' => 'sometimes|boolean',
        ]);

        $link = DB::transaction(function () use ($business, $data) {
            if ($data['is_primary'] ?? false) {
                PmBusinessProjectLink::query()
                    ->where('business_id', $business->id)
                    ->update(['is_primary' => false]);
            }

            return PmBusinessProjectLink::updateOrCreate(
                [
                    'business_id' => $business->id,
                    'taskmandu_project_id' => $data['project_id'],
                ],
                [
                    'taskmandu_project_name' => trim($data['project_name']),
                    'is_primary' => $data['is_primary'] ?? false,
                ],
            );
        });

        return response()->json(['project_link' => $this->presentProjectLink($link)]);
    }

    public function removeProject(PmBusiness $business, string $projectId): JsonResponse
    {
        $deleted = PmBusinessProjectLink::query()
            ->where('business_id', $business->id)
            ->where('taskmandu_project_id', $projectId)
            ->delete();

        abort_unless($deleted > 0, 404);

        return response()->json(['deleted' => true]);
    }

    public function intakes(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'kind' => ['nullable', Rule::in(['request', 'idea'])],
        ]);

        $query = PmIntake::query()
            ->with(['business:id,name,slug', 'taskLinks.card'])
            ->latest('updated_at')
            ->limit(200);

        if (! empty($filters['kind'])) {
            $query->where('kind', $filters['kind']);
        }

        return response()->json([
            'intakes' => $query->get()->map(fn (PmIntake $intake) => $this->presentIntake($intake)),
        ]);
    }

    public function storeIntake(Request $request): JsonResponse
    {
        $data = $request->validate([
            'kind' => ['required', Rule::in(['request', 'idea'])],
            'business_id' => 'nullable|integer|exists:pm_businesses,id',
            'title' => 'required|string|max:200',
            'description' => 'nullable|string|max:10000',
            'source_type' => ['sometimes', Rule::in(['boss', 'client', 'team', 'self', 'other'])],
            'source_name' => 'nullable|string|max:120',
            'priority' => ['sometimes', Rule::in(['low', 'medium', 'high', 'critical'])],
            'requested_due_at' => 'nullable|date_format:Y-m-d',
            'linked_project_id' => ['nullable', 'regex:/^[0-9a-fA-F]{24}$/'],
            'linked_project_name' => 'nullable|required_with:linked_project_id|string|max:200',
            'client_name' => 'nullable|string|max:200',
            'project_to_create' => 'nullable|string|max:200',
            'estimate_hours' => 'nullable|numeric|min:0|max:100000',
        ]);

        $data['title'] = trim($data['title']);
        if (! empty($data['linked_project_name'])) {
            $data['linked_project_name'] = trim($data['linked_project_name']);
        }
        $data['status'] = $data['kind'] === 'request' ? 'received' : 'captured';
        $data['source_type'] = $data['source_type'] ?? 'other';
        $data['priority'] = $data['priority'] ?? 'medium';
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;

        $intake = PmIntake::create($data)->load(['business:id,name,slug', 'taskLinks.card']);

        return response()->json(['intake' => $this->presentIntake($intake)], 201);
    }

    public function updateIntake(Request $request, PmIntake $intake, IntakeFitService $fit, TaskmanduSync $taskmanduSync): JsonResponse
    {
        $statuses = $intake->kind === 'request' ? self::REQUEST_STATUSES : self::IDEA_STATUSES;

        $data = $request->validate([
            'business_id' => 'sometimes|nullable|integer|exists:pm_businesses,id',
            'title' => 'sometimes|required|string|max:200',
            'description' => 'sometimes|nullable|string|max:10000',
            'source_type' => ['sometimes', Rule::in(['boss', 'client', 'team', 'self', 'other'])],
            'source_name' => 'sometimes|nullable|string|max:120',
            'priority' => ['sometimes', Rule::in(['low', 'medium', 'high', 'critical'])],
            'requested_due_at' => 'sometimes|nullable|date_format:Y-m-d',
            'linked_project_id' => ['sometimes', 'nullable', 'regex:/^[0-9a-fA-F]{24}$/'],
            'linked_project_name' => 'sometimes|nullable|required_with:linked_project_id|string|max:200',
            'clarification' => 'sometimes|nullable|string|max:5000',
            'decision_notes' => 'sometimes|nullable|string|max:5000',
            'status' => ['sometimes', Rule::in($statuses)],
            'client_name' => 'sometimes|nullable|string|max:200',
            'project_to_create' => 'sometimes|nullable|string|max:200',
            'estimate_hours' => 'sometimes|nullable|numeric|min:0|max:100000',
            'allocations' => 'sometimes|nullable|array|max:200',
            'allocations.*.week' => 'required|date_format:Y-m-d',
            'allocations.*.person_id' => 'required|string|max:80',
            'allocations.*.name' => 'nullable|string|max:120',
            'allocations.*.task' => 'nullable|string|max:200',
            'allocations.*.description' => 'nullable|string|max:5000',
            'allocations.*.priority' => 'nullable|in:low,medium,high,critical',
            'allocations.*.due' => 'nullable|date_format:Y-m-d',
            'allocations.*.hours' => 'required|numeric|min:0|max:1000',
            'allocations.*.subtasks' => 'nullable|array|max:50',
            'allocations.*.subtasks.*.title' => 'required|string|max:200',
            'allocations.*.subtasks.*.person_id' => 'nullable|string|max:80',
            'allocations.*.subtasks.*.name' => 'nullable|string|max:120',
            'allocations.*.subtasks.*.due' => 'nullable|date_format:Y-m-d',
            'staged_moves' => 'sometimes|nullable|array|max:100',
            'staged_moves.*.week' => 'required|date_format:Y-m-d',
            'staged_moves.*.source' => 'required|in:plan,taskmandu',
            'staged_moves.*.item_id' => 'required|string|max:80',
            'staged_moves.*.title' => 'nullable|string|max:300',
            'staged_moves.*.action' => 'required|in:move,defer',
            'staged_moves.*.from_id' => 'required|string|max:80',
            'staged_moves.*.from_name' => 'nullable|string|max:120',
            'staged_moves.*.to_id' => 'required_if:staged_moves.*.action,move|nullable|string|max:80',
            'staged_moves.*.to_name' => 'nullable|string|max:120',
            'staged_moves.*.new_due' => 'required_if:staged_moves.*.action,defer|nullable|date_format:Y-m-d',
        ]);

        $hasLinkedTasks = $intake->taskLinks()->exists();

        if (($data['status'] ?? null) === 'planned' && $intake->status !== 'planned') {
            abort(422, 'This status is set automatically after tasks have been created in Taskmandu.');
        }

        if ($hasLinkedTasks && array_key_exists('status', $data) && $data['status'] !== 'planned') {
            abort(422, 'This item is already in delivery. Update the linked Tasks in Taskmandu instead.');
        }

        if ($hasLinkedTasks
            && array_key_exists('linked_project_id', $data)
            && $data['linked_project_id'] !== $intake->linked_project_id) {
            abort(422, 'The project cannot be changed after tasks have been linked to this request.');
        }

        if (! empty($data['linked_project_name'])) {
            $data['linked_project_name'] = trim($data['linked_project_name']);
        }

        if (isset($data['allocations'])) {
            $data['allocations'] = array_values(array_filter($data['allocations'], fn ($a) => (float) $a['hours'] > 0));
            foreach ($data['allocations'] as &$a) {
                $a['week'] = $fit->weekStart($a['week']);
            }
            unset($a);
        }

        // One front door, one rule: a request is only approved (or stays approved after an edit)
        // while everyone assigned to it has the free hours for it.
        $willBe = $data['status'] ?? $intake->status;
        if ($intake->kind === 'request' && $willBe === 'approved') {
            $merged = clone $intake;
            $merged->fill(array_intersect_key($data, array_flip(['estimate_hours', 'allocations', 'staged_moves', 'linked_project_id', 'project_to_create'])));
            // Hours reserved for people are what the check protects. Approving with nobody assigned reserves nothing.
            $reserves = collect($merged->allocations ?? [])->contains(fn ($a) => (float) ($a['hours'] ?? 0) > 0) || ! empty($merged->staged_moves);
        }
        if ($intake->kind === 'request' && $willBe === 'approved' && ($reserves ?? false)) {
            if (! $merged->linked_project_id && ! trim((string) $merged->project_to_create)) {
                abort(422, 'Choose a Taskmandu project, or name the project to be created, before approving.');
            }
            $result = $fit->checkIntake($merged);
            if (! $result['ok']) {
                return response()->json(['message' => 'Cannot approve: '.implode(' ', $result['errors']), 'fit' => $result], 422);
            }
            $data['fit_status'] = 'ok';
            $data['fit_checked_at'] = now();

            if (! empty($merged->staged_moves)) {
                $changes = $fit->describeMoves($merged->staged_moves);
                $remote = array_values(array_filter($changes, fn ($c) => $c['owner'] === 'taskmandu'));
                if ($remote && ! $request->boolean('confirm_taskmandu')) {
                    return response()->json(['message' => 'These Taskmandu tasks will change. Confirm to apply them.', 'needs_confirmation' => true, 'changes' => $changes], 422);
                }
                $data['staged_moves'] = null;
                $data['updated_by'] = $request->user()?->id;
                try {
                    $fit->applyMoves($merged, $taskmanduSync, (string) ($request->user()?->name ?? 'PM Dashboard'), function (array $applied) use ($intake, $data, $merged) {
                        $intake->fill($data + ['applied_moves' => array_merge($merged->applied_moves ?? [], $applied)])->save();
                    });
                } catch (\RuntimeException $e) {
                    return response()->json(['message' => $e->getMessage()], 422);
                }

                return response()->json(['intake' => $this->presentIntake($intake->fresh()->load(['business:id,name,slug', 'taskLinks.card']))]);
            }
        }

        $data['updated_by'] = $request->user()?->id;
        $intake->fill($data)->save();

        return response()->json([
            'intake' => $this->presentIntake($intake->fresh()->load(['business:id,name,slug', 'taskLinks.card'])),
        ]);
    }

    /** Every staff member's free hours for a week (what-if staged moves applied). Used by the request page's "Assign to" lists. */
    public function freeHours(Request $request, IntakeFitService $fit): JsonResponse
    {
        $data = $request->validate(['week' => 'required|date_format:Y-m-d', 'intake_id' => 'nullable|integer', 'staged_moves' => 'nullable|array|max:100']);

        return response()->json($fit->freeHours($data['week'], $data['intake_id'] ?? null, $data['staged_moves'] ?? []));
    }

    /** Preview the fit of this request (optionally with unsaved estimate/allocations). Nothing is saved. */
    public function fitIntake(Request $request, PmIntake $intake, IntakeFitService $fit): JsonResponse
    {
        $data = $request->validate([
            'estimate_hours' => 'nullable|numeric|min:0|max:100000',
            'allocations' => 'nullable|array|max:200',
            'allocations.*.week' => 'required|date_format:Y-m-d',
            'allocations.*.person_id' => 'required|string|max:80',
            'allocations.*.name' => 'nullable|string|max:120',
            'allocations.*.task' => 'nullable|string|max:200',
            'allocations.*.description' => 'nullable|string|max:5000',
            'allocations.*.priority' => 'nullable|in:low,medium,high,critical',
            'allocations.*.due' => 'nullable|date_format:Y-m-d',
            'allocations.*.hours' => 'required|numeric|min:0|max:1000',
            'staged_moves' => 'nullable|array|max:100',
        ]);

        return response()->json(['fit' => $fit->checkIntake(
            $intake,
            array_key_exists('estimate_hours', $data) ? (float) $data['estimate_hours'] : null,
            array_key_exists('allocations', $data) ? $data['allocations'] : null,
            array_key_exists('staged_moves', $data) ? ($data['staged_moves'] ?? []) : null,
        )]);
    }

    /** One person's work for a week, with the staged moves applied, and who has room for each item. */
    public function intakeRoom(Request $request, PmIntake $intake, IntakeFitService $fit): JsonResponse
    {
        $data = $request->validate([
            'week' => 'required|date_format:Y-m-d',
            'person_id' => 'required|string|max:80',
            'staged_moves' => 'nullable|array|max:100',
        ]);

        return response()->json($fit->room($data['week'], $data['person_id'], $intake->id, $data['staged_moves'] ?? $intake->staged_moves ?? []));
    }

    public function deleteIntake(PmIntake $intake): JsonResponse
    {
        $intake->delete();

        return response()->json(['deleted' => true]);
    }

    private function presentBusiness(PmBusiness $business): array
    {
        return [
            'id' => $business->id,
            'name' => $business->name,
            'slug' => $business->slug,
            'description' => $business->description,
            'status' => $business->status,
            'project_links' => $business->projectLinks
                ->map(fn (PmBusinessProjectLink $link) => $this->presentProjectLink($link))
                ->values(),
        ];
    }

    private function presentProjectLink(PmBusinessProjectLink $link): array
    {
        return [
            'id' => $link->id,
            'project_id' => $link->taskmandu_project_id,
            'project_name' => $link->taskmandu_project_name,
            'is_primary' => (bool) $link->is_primary,
        ];
    }

    private function presentIntake(PmIntake $intake): array
    {
        return [
            'id' => $intake->id,
            'kind' => $intake->kind,
            'status' => $intake->status,
            'priority' => $intake->priority,
            'title' => $intake->title,
            'description' => $intake->description,
            'source_type' => $intake->source_type,
            'source_name' => $intake->source_name,
            'business_id' => $intake->business_id,
            'business' => $intake->business ? [
                'id' => $intake->business->id,
                'name' => $intake->business->name,
                'slug' => $intake->business->slug,
            ] : null,
            'requested_due_at' => $intake->requested_due_at?->toDateString(),
            'clarification' => $intake->clarification,
            'decision_notes' => $intake->decision_notes,
            'linked_project_id' => $intake->linked_project_id,
            'linked_project_name' => $intake->linked_project_name,
            'linked_task_id' => $intake->linked_task_id,
            'client_name' => $intake->client_name,
            'project_to_create' => $intake->project_to_create,
            'estimate_hours' => $intake->estimate_hours,
            'allocations' => $intake->allocations ?? [],
            'staged_moves' => $intake->staged_moves ?? [],
            'applied_moves' => $intake->applied_moves ?? [],
            'fit_status' => $intake->fit_status,
            'fit_checked_at' => $intake->fit_checked_at?->toIso8601String(),
            'legacy' => $intake->legacy_key !== null,
            'legacy_key' => $intake->legacy_key,
            'task_links' => $intake->taskLinks
                ->map(fn (PmIntakeTaskLink $link) => [
                    'id' => $link->id,
                    'project_id' => $link->project_id,
                    'project_name' => $link->project_name,
                    'task_id' => $link->task_id,
                    'card_id' => $link->card_id,
                    'title' => $link->title,
                    'url' => $link->url,
                    'status' => $link->card?->status,
                    'assignee' => $link->card?->assignee,
                    'due_at' => $link->card?->due_at?->toDateString(),
                ])
                ->values(),
            'created_at' => $intake->created_at?->toIso8601String(),
            'updated_at' => $intake->updated_at?->toIso8601String(),
        ];
    }
}
