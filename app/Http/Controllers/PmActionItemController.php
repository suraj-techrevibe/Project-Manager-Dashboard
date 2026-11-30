<?php

namespace App\Http\Controllers;

use App\Models\PmActionItem;
use App\Models\PmIntake;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PmActionItemController extends Controller
{
    /** Where "Send to…" can go. 'request' and 'idea' create a real record; the rest are hand-offs the client opens. */
    public const TARGETS = [
        'goal' => 'Operations goal', 'request' => 'Operations request', 'idea' => 'Operations idea',
        'minutes' => 'Meeting minutes action', 'brief' => 'Brief to tickets', 'qa' => 'QA item', 'weekly' => 'Weekly plan',
    ];

    public function index(Request $request): JsonResponse
    {
        $today = now()->toDateString();
        $items = PmActionItem::where('user_id', $request->user()->id)->limit(1000)->get()
            ->each(fn (PmActionItem $i) => $i->setAttribute('rank', $i->rank($today)))
            ->sort(function (PmActionItem $a, PmActionItem $b) {
                if ($a->rank !== $b->rank) return $a->rank <=> $b->rank;
                $ka = [$a->due_date?->toDateString() ?? '9999', $a->rank === 5 ? $a->created_at->timestamp : -$a->created_at->timestamp];
                $kb = [$b->due_date?->toDateString() ?? '9999', $b->rank === 5 ? $b->created_at->timestamp : -$b->created_at->timestamp];
                return $ka <=> $kb;
            })->values();

        return response()->json(['items' => $items, 'attention' => $this->attention($items, $today), 'targets' => self::TARGETS]);
    }

    /** Counts that are always computed from every unfinished record, never from a filter. */
    private function attention($items, string $today): array
    {
        $active = $items->filter(fn (PmActionItem $i) => $i->isActive());
        $inboxCut = now()->subDays(PmActionItem::INBOX_DAYS);
        $staleCut = now()->subDays(PmActionItem::STALE_DAYS);
        $week = now()->addDays(7)->toDateString();

        return [
            'starred' => $active->where('starred', true)->count(),
            'overdue' => $active->filter(fn ($i) => $i->due_date && $i->due_date->toDateString() < $today)->count(),
            'due_today' => $active->filter(fn ($i) => $i->due_date && $i->due_date->toDateString() === $today)->count(),
            'follow_ups_due' => $active->filter(fn ($i) => $i->follow_up_date && $i->follow_up_date->toDateString() <= $today)->count(),
            'waiting_no_date' => $active->filter(fn ($i) => $i->status === 'Waiting' && ! $i->follow_up_date)->count(),
            'upcoming' => $active->filter(fn ($i) => $i->due_date && $i->due_date->toDateString() > $today && $i->due_date->toDateString() <= $week)->count(),
            'inbox' => $active->filter(fn ($i) => $i->inInbox())->count(),
            'inbox_old' => $active->filter(fn ($i) => $i->inInbox() && $i->created_at <= $inboxCut)->count(),
            'high_no_plan' => $active->filter(fn ($i) => $i->priority === 'High' && ! $i->due_date && ! $i->follow_up_date)->count(),
            'stale' => $active->filter(fn ($i) => $i->updated_at <= $staleCut)->count(),
            'inbox_days' => PmActionItem::INBOX_DAYS,
            'stale_days' => PmActionItem::STALE_DAYS,
        ];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'kind' => ['sometimes', Rule::in(PmActionItem::KINDS)],
            'title' => 'required_without:text|nullable|string|max:200',
            'text' => 'nullable|string|max:5000',
            'notes' => 'nullable|string|max:5000',
            'business' => 'nullable|string|max:160',
            'project_name' => 'nullable|string|max:200',
            'source' => 'nullable|string|max:80',
            'priority' => ['sometimes', Rule::in(['High', 'Medium', 'Low'])],
            'starred' => 'sometimes|boolean',
            'due_date' => 'nullable|date',
            'follow_up_date' => 'nullable|date',
            'waiting_for' => 'nullable|string|max:120',
        ]);

        // Free-text capture: the original text is always kept untouched; the title is just its first line.
        if (filled($data['text'] ?? null)) {
            $text = trim($data['text']);
            $first = trim(strtok($text, "\n") ?: $text);
            $data['title'] = mb_substr($first, 0, 200);
            $data['original_text'] = $text;
            $data['notes'] = $data['notes'] ?? (mb_strlen($text) > mb_strlen($data['title']) ? $text : null);
            $data['kind'] = $data['kind'] ?? 'Note';
        }
        unset($data['text']);
        abort_if(blank($data['title'] ?? null), 422, 'Nothing to save.');

        $data += ['kind' => 'Action', 'source' => 'My Action List', 'priority' => 'Medium'];
        // Structured entries (old form / API) arrive already classified; free-text captures wait in the Inbox.
        $data['organised_at'] = ($data['kind'] === 'Note' || $data['kind'] === 'Rough note') ? null : now();
        $data['user_id'] = $request->user()->id;

        return response()->json(['item' => PmActionItem::create($data)], 201);
    }

    public function update(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        $data = $request->validate([
            'kind' => ['sometimes', Rule::in(PmActionItem::KINDS)],
            'title' => 'sometimes|required|string|max:200',
            'notes' => 'nullable|string|max:5000',
            'business' => 'nullable|string|max:160',
            'project_name' => 'nullable|string|max:200',
            'priority' => ['sometimes', Rule::in(['High', 'Medium', 'Low'])],
            'starred' => 'sometimes|boolean',
            'status' => ['sometimes', Rule::in(['Open', 'Waiting', 'Done', 'Archived'])],
            'due_date' => 'nullable|date',
            'follow_up_date' => 'nullable|date',
            'waiting_for' => 'nullable|string|max:120',
            'organised' => 'sometimes|boolean',
        ]);
        if (($data['status'] ?? null) === 'Done') $data['completed_at'] = $item->completed_at ?? now();
        elseif (isset($data['status']) && $data['status'] !== 'Done') $data['completed_at'] = null;
        if (array_key_exists('organised', $data)) {
            $data['organised_at'] = $data['organised'] ? ($item->organised_at ?? now()) : null;
            unset($data['organised']);
        }
        $item->update($data);
        return response()->json(['item' => $item->fresh()]);
    }

    /** Record a follow-up that was just made, and (optionally) when to chase next. Never closes the item. */
    public function followUp(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        $data = $request->validate([
            'body' => 'nullable|string|max:2000',
            'follow_up_date' => 'nullable|date',
            'waiting_for' => 'nullable|string|max:120',
        ]);
        $item->events()->create(['user_id' => $request->user()->id, 'type' => 'follow_up', 'body' => $data['body'] ?? null, 'follow_up_date' => $data['follow_up_date'] ?? null]);
        $item->update([
            'last_followed_up_at' => now(),
            'follow_up_date' => $data['follow_up_date'] ?? null,
            'waiting_for' => $data['waiting_for'] ?? $item->waiting_for,
            'status' => $item->status === 'Open' && filled($data['waiting_for'] ?? $item->waiting_for) ? 'Waiting' : $item->status,
        ]);
        return response()->json(['item' => $item->fresh()]);
    }

    public function events(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        return response()->json(['events' => $item->events()->limit(100)->get()]);
    }

    /** "Send to…": 'request' / 'idea' create a record in Operations; every target is remembered on the note. */
    public function send(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        $data = $request->validate(['target' => ['required', Rule::in(array_keys(self::TARGETS))]]);
        $target = $data['target'];
        $created = null;

        if (in_array($target, ['request', 'idea'], true)) {
            $intake = PmIntake::create([
                'kind' => $target,
                'title' => mb_substr($item->title, 0, 200),
                'description' => $item->original_text ?? $item->notes,
                'status' => $target === 'request' ? 'received' : 'captured',
                'source_type' => 'self',
                'priority' => strtolower($item->priority),
                'requested_due_at' => $item->due_date?->toDateString(),
                'created_by' => $request->user()->id,
                'updated_by' => $request->user()->id,
            ]);
            $created = $intake->id;
        }

        $item->events()->create(['user_id' => $request->user()->id, 'type' => 'sent', 'body' => 'Sent to ' . self::TARGETS[$target]]);
        $item->update(['sent_to' => $target, 'sent_at' => now(), 'organised_at' => $item->organised_at ?? now()]);
        return response()->json(['item' => $item->fresh(), 'created_id' => $created]);
    }

    public function destroy(Request $request, PmActionItem $item): JsonResponse
    {
        abort_unless($item->user_id === $request->user()->id, 404);
        $item->delete();
        return response()->json(['deleted' => true]);
    }
}
