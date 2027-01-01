<?php

namespace App\Http\Controllers;

use App\Models\PmPrompt;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PmPromptController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['prompts' => PmPrompt::query()->orderBy('id')->get(['id', 'key', 'title', 'body'])]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request) + ['updated_by' => $request->user()?->id];
        // Saving the built-in prompt twice updates the one saved copy.
        $prompt = empty($data['key']) ? PmPrompt::create($data) : PmPrompt::updateOrCreate(['key' => $data['key']], $data);

        return response()->json(['prompt' => $prompt->only(['id', 'key', 'title', 'body'])], 201);
    }

    public function update(Request $request, PmPrompt $prompt): JsonResponse
    {
        $data = $this->validated($request);
        unset($data['key']);
        $prompt->update($data + ['updated_by' => $request->user()?->id]);

        return response()->json(['prompt' => $prompt->only(['id', 'key', 'title', 'body'])]);
    }

    public function destroy(PmPrompt $prompt): JsonResponse
    {
        $prompt->delete();

        return response()->json(['deleted' => true]);
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'key' => ['sometimes', 'nullable', Rule::in(['goals'])],
            'title' => 'required|string|max:120',
            'body' => 'required|string|max:60000',
        ]);
    }
}
