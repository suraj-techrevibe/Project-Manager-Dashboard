<?php

namespace App\Http\Controllers;

use App\Models\PmProjectPlan;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PmProjectPlanController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['plans' => PmProjectPlan::query()->latest()->limit(100)->get()->map(fn ($plan) => $this->present($plan))]);
    }

    public function store(Request $request): JsonResponse
    {
        $plan = PmProjectPlan::create([...$this->validated($request), 'status' => 'draft', 'created_by' => $request->user()?->name]);
        return response()->json(['plan' => $this->present($plan)], 201);
    }

    public function update(Request $request, PmProjectPlan $plan): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Only a draft or returned project plan can be edited.');
        $plan->update($this->validated($request));
        return response()->json(['plan' => $this->present($plan->fresh())]);
    }

    public function submit(Request $request, PmProjectPlan $plan): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Only a draft or returned plan can be submitted.');
        abort_if(count($plan->work_items ?? []) === 0, 422, 'Add project work and estimates before submitting.');
        $plan->update(['status' => 'submitted_for_approval', 'submitted_by' => $request->user()?->name, 'submitted_at' => now(), 'boss_feedback' => null]);
        return response()->json(['plan' => $this->present($plan->fresh())]);
    }

    public function approve(Request $request, PmProjectPlan $plan): JsonResponse
    {
        abort_unless($plan->status === 'submitted_for_approval', 422, 'Only a submitted project plan can be approved.');
        $plan->update(['status' => 'approved', 'approved_by' => $request->user()?->name, 'approved_at' => now(), 'boss_feedback' => $request->input('boss_feedback')]);
        return response()->json(['plan' => $this->present($plan->fresh())]);
    }

    public function requestChanges(Request $request, PmProjectPlan $plan): JsonResponse
    {
        abort_unless($plan->status === 'submitted_for_approval', 422, 'Only a submitted project plan can be returned for changes.');
        $data = $request->validate(['boss_feedback' => 'required|string|max:3000']);
        $plan->update(['status' => 'changes_requested', 'boss_feedback' => $data['boss_feedback']]);
        return response()->json(['plan' => $this->present($plan->fresh())]);
    }

    public function destroy(PmProjectPlan $plan): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Only an unapproved project plan can be deleted.');
        $plan->delete();
        return response()->json(['deleted' => true]);
    }

    private function validated(Request $request): array
    {
        $data = $request->validate([
            'title' => 'required|string|max:200',
            'business_project_id' => ['required', 'regex:/^[0-9a-fA-F]{24}$/'],
            'business_project_name' => 'required|string|max:200',
            'brief' => 'nullable|string|max:5000',
            'start_date' => 'nullable|date_format:Y-m-d',
            'target_date' => 'nullable|date_format:Y-m-d',
            'work_items' => 'required|array|min:1|max:100',
            'work_items.*.uid' => 'required|string|max:80',
            'work_items.*.title' => 'required|string|max:200',
            'work_items.*.category' => ['required', Rule::in(['Requirements', 'Planning', 'Meetings', 'Design', 'Development', 'Coordination', 'QA', 'Testing', 'Revisions', 'Deployment', 'Follow-up', 'Other'])],
            'work_items.*.assignee' => ['required', Rule::in(['member1', 'member2', 'self'])],
            'work_items.*.estimate_hours' => 'required|numeric|min:0|max:1000',
            'work_items.*.notes' => 'nullable|string|max:1000',
            'rates' => 'required|array',
            'rates.member1_id' => 'nullable|string|max:100',
            'rates.member2_id' => 'nullable|string|max:100',
            'rates.member1_monthly' => 'required|numeric|min:0|max:1000000',
            'rates.member2_monthly' => 'required|numeric|min:0|max:1000000',
            'rates.self_monthly' => 'required|numeric|min:0|max:1000000',
            'rates.working_days' => 'required|integer|min:1|max:31',
            'rates.hours_per_day' => 'required|numeric|min:1|max:24',
            'contingency_percent' => 'required|numeric|min:0|max:100',
        ]);

        abort_if(
            ! empty($data['start_date']) && ! empty($data['target_date']) && $data['target_date'] < $data['start_date'],
            422,
            'Target completion must be on or after the planned start date.',
        );

        abort_if(
            ! empty($data['rates']['member1_id']) && $data['rates']['member1_id'] === ($data['rates']['member2_id'] ?? null),
            422,
            'Choose two different Taskmandu employees for Member 1 and Member 2.',
        );

        return $data;
    }

    private function present(PmProjectPlan $plan): array
    {
        return [
            'id' => $plan->id, 'title' => $plan->title,
            'business_project_id' => $plan->business_project_id, 'business_project_name' => $plan->business_project_name,
            'brief' => $plan->brief, 'start_date' => $plan->start_date?->toDateString(), 'target_date' => $plan->target_date?->toDateString(),
            'work_items' => $plan->work_items ?? [], 'rates' => $plan->rates ?? [],
            'contingency_percent' => (float) $plan->contingency_percent, 'status' => $plan->status,
            'boss_feedback' => $plan->boss_feedback, 'created_by' => $plan->created_by,
            'submitted_by' => $plan->submitted_by, 'submitted_at' => $plan->submitted_at?->toIso8601String(),
            'approved_by' => $plan->approved_by, 'approved_at' => $plan->approved_at?->toIso8601String(),
            'updated_at' => $plan->updated_at?->toIso8601String(),
        ];
    }
}
