<?php

namespace App\\Http\\Controllers;

use App\\Models\\PmSystemSpecification;
use Illuminate\\Http\\JsonResponse;
use Illuminate\\Http\\Request;
use Illuminate\\Validation\\Rule;

class PmSystemSpecificationController extends Controller
{
    public function index(): JsonResponse
    {
        $items = PmSystemSpecification::query()->with('business:id,name')->latest('updated_at')->get();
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
