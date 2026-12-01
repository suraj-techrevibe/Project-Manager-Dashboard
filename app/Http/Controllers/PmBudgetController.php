<?php

namespace App\Http\Controllers;

use App\Models\PmCostRate;
use App\Models\PmCostSetting;
use App\Models\PmProjectBudget;
use App\Services\Pm\BudgetService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Local records only: nothing here writes to Taskmandu.
 * The approval is recorded by the PM (who approved and when), whether or not the approver uses this app.
 */
class PmBudgetController extends Controller
{
    public function __construct(private BudgetService $budgets) {}

    public function index(): JsonResponse
    {
        return response()->json([
            'settings' => $this->budgets->settings(),
            'rates' => $this->presentRates(),
            'budgets' => PmProjectBudget::query()->orderBy('project_name')->orderByDesc('revision')->get()->map(fn ($b) => $this->present($b)),
            'usage' => $this->budgets->usageEntries(),
        ]);
    }

    /** Saves the whole rate list at once: what is sent is what is kept. */
    public function saveRates(Request $request): JsonResponse
    {
        $data = $request->validate([
            'working_days' => 'required|integer|min:1|max:31',
            'hours_per_day' => 'required|numeric|min:1|max:24',
            'rates' => 'present|array|max:200',
            'rates.*.name' => 'required|string|max:160',
            'rates.*.employee_id' => 'nullable|string|max:100',
            'rates.*.monthly_cost' => 'required|numeric|min:0|max:100000000',
        ]);

        $keys = collect($data['rates'])->map(fn ($r) => BudgetService::key($r['name']));
        if ($keys->duplicates()->isNotEmpty()) {
            throw ValidationException::withMessages(['rates' => 'Each person can have only one rate. Remove the duplicate name.']);
        }

        DB::transaction(function () use ($data) {
            $settings = PmCostSetting::query()->first() ?? new PmCostSetting;
            $settings->fill(['working_days' => $data['working_days'], 'hours_per_day' => $data['hours_per_day']])->save();

            PmCostRate::query()->delete();
            foreach ($data['rates'] as $rate) {
                PmCostRate::create([
                    'name' => trim($rate['name']),
                    'name_key' => BudgetService::key($rate['name']),
                    'employee_id' => $rate['employee_id'] ?? null,
                    'monthly_cost' => $rate['monthly_cost'],
                ]);
            }
        });
        $this->budgets->forget();

        return $this->index();
    }

    /** A new draft: the first budget for a project, or a revision of an approved one. */
    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request) + $request->validate([
            'project_id' => ['required', 'regex:/^[0-9a-fA-F]{24}$/'],
            'project_name' => 'required|string|max:200',
        ]);

        $budget = DB::transaction(function () use ($data, $request) {
            $existing = PmProjectBudget::query()->where('project_id', $data['project_id'])->lockForUpdate()->get();
            abort_if($existing->contains('status', 'draft'), 409, 'This business already has a draft budget. Open it instead of starting another.');

            return PmProjectBudget::create([
                ...$data,
                'revision' => (int) $existing->max('revision') + 1,
                'status' => 'draft',
                'created_by' => $request->user()?->name,
            ]);
        });

        return response()->json(['budget' => $this->present($budget)], 201);
    }

    public function update(Request $request, PmProjectBudget $budget): JsonResponse
    {
        abort_unless($budget->status === 'draft', 422, 'An approved budget cannot be changed. Create a revision instead.');
        $budget->update($this->validated($request));

        return response()->json(['budget' => $this->present($budget->fresh())]);
    }

    public function approve(Request $request, PmProjectBudget $budget): JsonResponse
    {
        abort_unless($budget->status === 'draft', 422, 'This budget is already approved.');
        $data = $request->validate([
            'approved_by' => 'required|string|max:160',
            'approved_on' => 'required|date_format:Y-m-d',
            'approval_note' => 'nullable|string|max:3000',
        ]);

        $estimate = $this->budgets->estimate($budget->lines ?? [], $budget->contingency_percent);
        abort_if($estimate['hours'] <= 0, 422, 'Add estimated hours before approving.');
        abort_if($estimate['missing_rates'] !== [], 422, 'Add a cost rate first for: '.implode(', ', array_map(fn ($n) => $n ?: 'lines with no person', $estimate['missing_rates'])).'.');

        $budget->update([
            ...$data,
            'status' => 'approved',
            'lines' => $estimate['lines'],
            'approved_hours' => $estimate['hours'],
            'approved_amount' => $estimate['amount'],
            'approval_recorded_by' => $request->user()?->name,
        ]);

        return response()->json(['budget' => $this->present($budget->fresh())]);
    }

    public function destroy(PmProjectBudget $budget): JsonResponse
    {
        abort_unless($budget->status === 'draft', 422, 'Only a draft budget can be deleted.');
        $budget->delete();

        return response()->json(['deleted' => true]);
    }

    private function validated(Request $request): array
    {
        $data = $request->validate([
            'scope' => 'nullable|string|max:5000',
            'start_date' => 'nullable|date_format:Y-m-d',
            'target_date' => 'nullable|date_format:Y-m-d',
            'contingency_percent' => 'required|numeric|min:0|max:100',
            'lines' => 'present|array|max:100',
            'lines.*.person' => 'nullable|string|max:160',
            'lines.*.employee_id' => 'nullable|string|max:100',
            'lines.*.description' => 'nullable|string|max:300',
            'lines.*.hours' => 'required|numeric|min:0|max:10000',
        ]);

        abort_if(
            ! empty($data['start_date']) && ! empty($data['target_date']) && $data['target_date'] < $data['start_date'],
            422,
            'Target completion must be on or after the start date.',
        );

        $data['lines'] = array_values(array_map(fn ($l) => [
            'person' => trim((string) ($l['person'] ?? '')),
            'employee_id' => $l['employee_id'] ?? null,
            'description' => trim((string) ($l['description'] ?? '')),
            'hours' => (float) $l['hours'],
        ], $data['lines'] ?? []));

        return $data;
    }

    private function presentRates(): array
    {
        return $this->budgets->rates()->map(fn (PmCostRate $r) => [
            'name' => $r->name,
            'employee_id' => $r->employee_id,
            'monthly_cost' => $r->monthly_cost,
            'hourly_rate' => $this->budgets->hourly($r->monthly_cost),
        ])->values()->all();
    }

    private function present(PmProjectBudget $b): array
    {
        $approved = $b->status === 'approved';

        return [
            'id' => $b->id,
            'project_id' => $b->project_id,
            'project_name' => $b->project_name,
            'revision' => $b->revision,
            'status' => $b->status,
            'scope' => $b->scope,
            'start_date' => $b->start_date?->toDateString(),
            'target_date' => $b->target_date?->toDateString(),
            'contingency_percent' => $b->contingency_percent,
            'lines' => $b->lines ?? [],
            'approved_hours' => $approved ? $b->approved_hours : null,
            'approved_amount' => $approved ? $b->approved_amount : null,
            'approved_by' => $b->approved_by,
            'approved_on' => $b->approved_on?->toDateString(),
            'approval_note' => $b->approval_note,
        ];
    }
}
