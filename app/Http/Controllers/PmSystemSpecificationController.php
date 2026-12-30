<?php

namespace App\Http\Controllers;

use App\Models\PmSystemSpecification;
use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
use App\Models\PmRoadmapItem;
use App\Models\PmSystemSpecificationConversion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\DB;

class PmSystemSpecificationController extends Controller
{
    public function index(): JsonResponse
    {
        $items = PmSystemSpecification::query()->with(['business:id,name', 'conversion:id,specification_id,goal_id,plan_id,created_at'])->latest('updated_at')->get();
        return response()->json(['specifications' => $items]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        $item = PmSystemSpecification::create($data);
        return response()->json(['specification' => $item->fresh()->load('business:id,name')], 201);
    }

    public function update(Request $request, PmSystemSpecification $specification): JsonResponse
    {
        $specification->fill($this->validated($request, true) + ['updated_by' => $request->user()?->id])->save();
        return response()->json(['specification' => $specification->fresh()->load('business:id,name')]);
    }

    public function convert(Request $request, PmSystemSpecification $specification): JsonResponse
    {
        $data = $request->validate([
            'goal' => 'required|array',
            'goal.title' => 'required|string|max:200',
            'goal.description' => 'nullable|string|max:12000',
            'goal.goal_type' => ['nullable', Rule::in(['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'])],
            'goal.priority' => ['nullable', Rule::in(['auto', 'urgent', 'high', 'medium', 'low'])],
            'goal.source_notes' => 'nullable|string|max:10000',
            'plan' => 'required|array',
            'plan.title' => 'required|string|max:200',
            'plan.objective' => 'nullable|string|max:12000',
            'plan.background' => 'nullable|string|max:20000',
            'plan.proposed_approach' => 'nullable|string|max:30000',
            'plan.expected_outcomes' => 'nullable|string|max:20000',
            'plan.risks' => 'nullable|string|max:20000',
            'plan.resource_requirements' => 'nullable|string|max:20000',
            'plan.priority' => ['nullable', Rule::in(['auto', 'urgent', 'high', 'medium', 'low'])],
            'milestones' => 'required|array|min:1|max:100',
            'milestones.*.title' => 'required|string|max:200',
            'milestones.*.description' => 'required|string|max:12000',
            'milestones.*.success_measure' => 'nullable|string|max:12000',
            'milestones.*.dependencies' => 'nullable|string|max:2000',
            'milestones.*.notes' => 'nullable|string|max:3000',
            'milestones.*.priority' => ['nullable', Rule::in(['Critical', 'High', 'Medium', 'Low'])],
            'milestones.*.subtasks' => 'sometimes|array|max:50',
            'milestones.*.subtasks.*' => 'string|max:500',
            'open_questions' => 'sometimes|array|max:100',
            'open_questions.*' => 'string|max:1000',
        ]);

        $created = DB::transaction(function () use ($request, $specification, $data) {
            $source = PmSystemSpecification::query()->whereKey($specification->id)->lockForUpdate()->firstOrFail();
            abort_if($source->conversion()->exists(), 409, 'This system design has already been converted. Open its linked goal and plan instead.');

            $userId = $request->user()?->id;
            $goalData = $data['goal'];
            $goal = PmOperationGoal::create([
                'business_id' => $source->business_id,
                'title' => trim($goalData['title']),
                'description' => $goalData['description'] ?? $source->purpose,
                'goal_type' => $goalData['goal_type'] ?? 'business_goal',
                'priority' => $goalData['priority'] ?? 'medium',
                'status' => 'active',
                'start_date' => null,
                'target_date' => null,
                'source_notes' => trim(implode("\n\n", array_filter([
                    $goalData['source_notes'] ?? null,
                    'Source: System Planning #' . $source->id . ' — ' . $source->name,
                ]))),
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);

            $planData = $data['plan'];
            $plan = PmOperationPlan::create([
                'business_id' => $source->business_id,
                'goal_id' => $goal->id,
                'title' => trim($planData['title']),
                'priority' => $planData['priority'] ?? 'medium',
                'status' => 'draft',
                'objective' => $planData['objective'] ?? $source->purpose,
                'background' => $planData['background'] ?? null,
                'proposed_approach' => $planData['proposed_approach'] ?? null,
                'proposed_tasks' => [],
                'timeline' => [],
                'resource_requirements' => $planData['resource_requirements'] ?? null,
                'expected_outcomes' => $planData['expected_outcomes'] ?? null,
                'risks' => $planData['risks'] ?? null,
                'additional_notes' => trim(implode("\n\n", array_filter([
                    'Converted from System Planning #' . $source->id . ' — ' . $source->name,
                    !empty($data['open_questions']) ? "Open questions:\n- " . implode("\n- ", $data['open_questions']) : null,
                ]))),
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);
            $plan->linkedGoals()->sync([$goal->id => ['is_primary' => true]]);

            $items = [];
            foreach ($data['milestones'] as $index => $milestone) {
                $subtasks = array_values(array_filter(array_map(
                    fn ($title) => trim($title),
                    $milestone['subtasks'] ?? []
                )));
                $item = PmRoadmapItem::create([
                    'plan_id' => $plan->id,
                    'goal_id' => $goal->id,
                    'title' => trim($milestone['title']),
                    'description' => trim($milestone['description']),
                    'item_type' => 'milestone',
                    'sequence' => $index,
                    'start_date' => null,
                    'target_date' => null,
                    'status' => 'planned',
                    'success_measure' => $milestone['success_measure'] ?? null,
                    'task_details' => [
                        'priority' => $milestone['priority'] ?? 'Medium',
                        'dependencies' => $milestone['dependencies'] ?? null,
                        'notes' => $milestone['notes'] ?? null,
                        'subtasks' => array_map(fn ($title) => [
                            'title' => $title,
                            'owner_id' => null,
                            'owner_name' => null,
                            'due_date' => null,
                        ], $subtasks),
                    ],
                    'created_by' => $userId,
                    'updated_by' => $userId,
                ]);
                $items[] = $item;
            }

            $conversion = PmSystemSpecificationConversion::create([
                'specification_id' => $source->id,
                'goal_id' => $goal->id,
                'plan_id' => $plan->id,
                'converted_by' => $userId,
            ]);

            return compact('goal', 'plan', 'items', 'conversion');
        });

        return response()->json([
            'conversion' => [
                'id' => $created['conversion']->id,
                'goal_id' => $created['goal']->id,
                'plan_id' => $created['plan']->id,
                'created_at' => $created['conversion']->created_at?->toIso8601String(),
            ],
            'goal' => ['id' => $created['goal']->id, 'title' => $created['goal']->title],
            'plan' => ['id' => $created['plan']->id, 'title' => $created['plan']->title],
            'milestones_created' => count($created['items']),
        ], 201);
    }

    public function destroy(PmSystemSpecification $specification): JsonResponse
    {
        $specification->delete();
        return response()->json(['deleted' => true]);
    }

    private function validated(Request $request, bool $partial = false): array
    {
        return $request->validate([
            'name' => ($partial ? 'sometimes|' : '').'required|string|max:200',
            'business_id' => 'sometimes|nullable|integer|exists:pm_businesses,id',
            'system_type' => ['sometimes', 'required', Rule::in(['admin_dashboard', 'website'])],
            'purpose' => 'sometimes|nullable|string|max:12000',
            'structure' => 'sometimes|array|max:100',
            'structure.*.title' => 'required|string|max:200',
            'structure.*.description' => 'nullable|string|max:12000',
            'structure.*.requirements' => 'nullable|string|max:20000',
            'references' => 'sometimes|array|max:100',
            'references.*.url' => 'required|url|max:2000',
            'references.*.title' => 'nullable|string|max:200',
            'references.*.notes' => 'nullable|string|max:3000',
            'ideas' => 'sometimes|array|max:100',
            'ideas.*' => 'string|max:3000',
            'discussion_notes' => 'sometimes|nullable|string|max:50000',
        ]);
    }
}
