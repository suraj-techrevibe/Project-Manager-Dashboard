<?php

namespace App\Http\Controllers;

use App\Models\PmActionItem;
use App\Models\PmCard;
use App\Models\PmOperationGoal;
use App\Models\PmOperationPlan;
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

    /** Everything archived, one kind at a time, 50 rows a page. */
    public function list(Request $request): JsonResponse
    {
        $data = $request->validate(['type' => 'required|in:tasks,plans,goals,actions', 'q' => 'nullable|string|max:100', 'page' => 'nullable|integer|min:1']);
        $queries = [
            'tasks' => PmCard::query()->archived(),
            'plans' => PmOperationPlan::query()->where(fn ($q) => $q->whereNotNull('archived_at')->orWhere('status', 'archived')),
            'goals' => PmOperationGoal::query()->whereNotNull('archived_at'),
            'actions' => PmActionItem::query()->where('user_id', $request->user()->id)->where('status', 'Archived'),
        ];
        $counts = collect($queries)->map(fn ($q) => (clone $q)->count());
        $query = $queries[$data['type']];
        if ($term = mb_strtolower(trim($data['q'] ?? ''))) {
            $query->whereRaw("lower(title) like ? escape '!'", ['%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term).'%']);
        }
        $page = $query->orderByDesc($data['type'] === 'actions' ? 'updated_at' : 'archived_at')->orderByDesc('id')->paginate(50);

        return response()->json(['counts' => $counts, 'more' => $page->hasMorePages(), 'items' => collect($page->items())->map(fn ($row) => [
            'id' => $row->id, 'task_id' => $row->task_id ?? null, 'title' => $row->title,
            'meta' => $data['type'] === 'tasks' ? implode(' · ', array_filter([$row->project_name, $row->assignee])) : null,
            'archived_at' => ($data['type'] === 'actions' ? $row->updated_at : $row->archived_at)?->toIso8601String(),
        ])]);
    }

    public function restoreAction(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        $item->update(['status' => 'Done']);
        $item->touch();

        return response()->json(['ok' => true]);
    }

    /** Apply the same rules the nightly job uses, without waiting for it. */
    public function run(ArchiveService $archive): JsonResponse
    {
        $days = (int) config('pm.archive.days', 14);
        $done = $archive->archiveOperations($days);

        return response()->json(['tasks' => $archive->archive($days), 'actions' => $archive->archiveActions($days)] + $done);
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
