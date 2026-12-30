<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Models\PmPlanWorkspace;
use App\Models\PmRoadmapItem;
use App\Models\PmSubtask;
use Illuminate\Support\Facades\Cache;

/**
 * Keeps a milestone's status in step with its task. The Taskmandu card wins; before it is sent,
 * the Plan manager task moves it forward. A milestone with no task stays as it was set by hand.
 */
class MilestoneSync
{
    /** Reads call this on every load; the work is skipped if it already ran in the last 10 seconds. */
    public static function run(bool $force = false): void
    {
        if (! $force && ! Cache::add('pm:milestone-sync', 1, 10)) {
            return;
        }

        $held = collect(PmPlanWorkspace::query()->first()?->data['tasks'] ?? [])
            ->filter(fn ($t) => ! empty($t['roadmap_item_id']))
            ->keyBy(fn ($t) => (int) $t['roadmap_item_id']);

        $items = PmRoadmapItem::query()->with('taskCard')
            ->where(fn ($q) => $q->whereNotNull('task_card_id')->orWhereIn('id', $held->keys()->all()))
            ->get();

        foreach ($items as $item) {
            $task = $held->get($item->id);
            $card = $item->taskCard
                ?? (empty($task['tmid']) ? null : PmCard::query()->where('task_id', (string) $task['tmid'])->first());

            if ($card) {
                $item->task_card_id = $card->id;
                $item->status = self::fromCard($card, $item->status);
                self::copyDetails($item, $card);
            } else {
                $item->status = match ($task['st'] ?? null) {
                    'done' => 'completed',
                    'doing' => 'in_progress',
                    default => $item->status,
                };
            }

            if ($item->isDirty()) {
                $item->save();
            }
        }
    }

    /** Once a task is in Taskmandu, its details are the truth. An empty value there never wipes one here. */
    private static function copyDetails(PmRoadmapItem $item, PmCard $card): void
    {
        $details = $item->task_details ?? [];
        $subtasks = PmSubtask::query()->where('task_id', (string) $card->task_id)->orderBy('id')->get()
            ->map(fn ($s) => ['title' => mb_substr((string) $s->title, 0, 200), 'owner_name' => $s->assignee ?: null, 'due_date' => $s->due_at ? substr((string) $s->due_at, 0, 10) : null])
            ->filter(fn ($s) => $s['title'] !== '')->take(50)->values()->all();
        $due = $card->due_at?->toDateString();

        $fresh = array_filter([
            'owner_name' => $card->assignee,
            'project_id' => $card->project_id,
            'project_name' => $card->project_name,
            'priority' => in_array($card->priority, ['Low', 'Medium', 'High', 'Critical'], true) ? $card->priority : null,
            'due_date' => $due,
            'estimate_hours' => (float) $card->estimated_hours ?: null,
            'subtasks' => $subtasks,
        ]);
        // The stored ids belong to the old values, so drop them when the name changes.
        if (isset($fresh['owner_name']) && $fresh['owner_name'] !== ($details['owner_name'] ?? null)) {
            $details['owner_id'] = null;
        }
        $merged = array_merge($details, $fresh);
        if ($merged != ($item->task_details ?? [])) {
            $item->task_details = $merged;
        }

        if (filled($card->title)) {
            $item->title = mb_substr((string) $card->title, 0, 200);
        }
        if (filled($card->description)) {
            $item->description = $card->description;
        }
        if ($due && $item->target_date?->toDateString() !== $due) {
            $item->target_date = $due;
        }
    }

    private static function fromCard(PmCard $card, string $current): string
    {
        return match (true) {
            $card->isDone() => 'completed',
            $card->status === 'Cancelled' => 'cancelled',
            $card->status === 'Blocked' => 'blocked',
            in_array($card->effectiveStatus(), ['In Progress', 'In Review'], true) => 'in_progress',
            // Not started: keep a hold the user set by hand.
            in_array($current, ['blocked', 'cancelled'], true) => $current,
            default => 'planned',
        };
    }
}
