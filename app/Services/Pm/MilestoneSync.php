<?php

namespace App\Services\Pm;

use App\Models\PmCard;
use App\Models\PmPlanWorkspace;
use App\Models\PmRoadmapItem;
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
