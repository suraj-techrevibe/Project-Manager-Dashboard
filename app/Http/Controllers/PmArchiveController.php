<?php

namespace App\Http\Controllers;

use App\Models\PmCard;
use App\Services\Pm\ArchiveService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PmArchiveController extends Controller
{
    public function archiveCompleted(ArchiveService $archive): JsonResponse
    {
        return response()->json(['archived' => $archive->archive(null)]);
    }

    public function restore(Request $request, ArchiveService $archive): JsonResponse
    {
        $data = $request->validate(['task_id' => 'required|string|max:100']);

        return response()->json(['restored' => $archive->restore($data['task_id'])]);
    }

    public function restoreAll(ArchiveService $archive): JsonResponse
    {
        return response()->json(['restored' => $archive->restore(null)]);
    }

    /** Server-side search of archived tasks, 50 at a time. */
    public function search(Request $request): JsonResponse
    {
        $data = $request->validate(['q' => 'required|string|max:100', 'page' => 'nullable|integer|min:1']);
        $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($data['q'])).'%';
        $page = PmCard::query()->archived()
            ->where(fn ($q) => collect(['title', 'description', 'project_name', 'assignee'])
                ->each(fn ($c) => $q->orWhereRaw("lower({$c}) like ? escape '!'", [$like])))
            ->orderByDesc('completed_at')->paginate(50, ['id', 'task_id']);

        return response()->json(['task_ids' => collect($page->items())->pluck('task_id')->filter()->values(), 'total' => $page->total(), 'more' => $page->hasMorePages()]);
    }
}
