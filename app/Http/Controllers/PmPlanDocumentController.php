<?php

namespace App\Http\Controllers;

use App\Models\PmPlanDocument;
use App\Services\Pm\GitHubService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PmPlanDocumentController extends Controller
{
    public function index(): JsonResponse
    {
        $items = PmPlanDocument::query()->with('business:id,name')->latest('updated_at')->get();
        return response()->json(['documents' => $items]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        $item = PmPlanDocument::create($data);
        return response()->json(['document' => $item->fresh()->load('business:id,name')], 201);
    }

    public function update(Request $request, PmPlanDocument $planDocument): JsonResponse
    {
        $planDocument->fill($this->validated($request, true) + ['updated_by' => $request->user()?->id])->save();
        return response()->json(['document' => $planDocument->fresh()->load('business:id,name')]);
    }

    public function destroy(PmPlanDocument $planDocument): JsonResponse
    {
        $planDocument->delete();
        return response()->json(['deleted' => true]);
    }

    /** Commit the markdown to a GitHub repo (creates or updates the file). Never merges; use a branch + PR for review. */
    public function push(Request $request, PmPlanDocument $planDocument, GitHubService $github): JsonResponse
    {
        $v = $request->validate([
            'repo' => ['required', 'string', 'regex:/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/'],
            'path' => ['required', 'string', 'max:255', 'regex:/^(?!.*\.\.)[A-Za-z0-9_.\/ -]+$/'],
            'branch' => ['nullable', 'string', 'max:100', 'regex:/^[A-Za-z0-9_.\/-]+$/'],
            'message' => 'nullable|string|max:200',
            'markdown' => 'required|string|max:200000',
        ]);

        if (! $github->configured()) {
            return response()->json(['message' => 'GITHUB_TOKEN is not set on the server.'], 422);
        }

        try {
            $result = $github->putFile(
                $v['repo'],
                $v['path'],
                $v['markdown'],
                $v['message'] ?? 'Update plan: '.$planDocument->title,
                $v['branch'] ?? null,
            );
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $planDocument->forceFill(['github_url' => $result['url'], 'updated_by' => $request->user()?->id])->save();

        return response()->json($result + ['document' => $planDocument->fresh()->load('business:id,name')]);
    }

    private function validated(Request $request, bool $partial = false): array
    {
        return $request->validate([
            'title' => ($partial ? 'sometimes|' : '').'required|string|max:200',
            'business_id' => 'sometimes|nullable|integer|exists:pm_businesses,id',
            'status' => 'sometimes|nullable|string|max:32',
            'summary' => 'sometimes|nullable|string|max:2000',
            'meta' => 'sometimes|nullable|array|max:40',
            'meta.*' => 'nullable|string|max:500',
            'sections' => ($partial ? 'sometimes|' : '').'required|array|max:40',
            'sections.*.heading' => 'required|string|max:200',
            'sections.*.body' => 'nullable|string|max:60000',
        ]);
    }
}
