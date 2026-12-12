<?php

namespace App\Http\Controllers;

use App\Models\PmActionItem;
use App\Models\PmCheckin;
use App\Models\PmCheckinSeen;
use App\Services\Pm\CheckinService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Read-only briefing plus ticks. Nothing here writes to Taskmandu. */
class PmCheckinController extends Controller
{
    public function show(Request $request, CheckinService $service): JsonResponse
    {
        return response()->json($service->payload((int) $request->user()->id));
    }

    /**
     * Sets or clears Discussed / Fixed and the "what was agreed" note for one item. Only the fields sent change.
     * Action-list items also use the action list's own follow-up log (Discussed) and Done status (Fixed, needs confirm).
     */
    public function tick(Request $request): JsonResponse
    {
        $d = $request->validate([
            'source' => ['required', Rule::in(PmCheckin::SOURCES)],
            'source_id' => 'required|string|max:64',
            'discussed' => 'sometimes|boolean',
            'fixed' => 'sometimes|boolean',
            'note' => 'sometimes|nullable|string|max:2000',
            'follow_up_date' => 'sometimes|nullable|date',
            'confirm' => 'sometimes|boolean',
        ]);
        $user = $request->user();

        $action = null;
        if ($d['source'] === 'action') {
            $action = PmActionItem::query()->where('user_id', $user->id)->find($d['source_id']);
            abort_unless($action, 404);
            if (($d['fixed'] ?? false) && empty($d['confirm'])) {
                return response()->json(['error' => 'Marking an action-list item fixed closes it. Confirm to continue.', 'needs_confirm' => true], 422);
            }
        }

        $tick = PmCheckin::query()->firstOrNew(['user_id' => $user->id, 'source_type' => $d['source'], 'source_id' => $d['source_id']]);
        $wasDiscussed = (bool) $tick->discussed_at;
        $wasFixed = (bool) $tick->fixed_at;
        if (array_key_exists('discussed', $d)) {
            $tick->discussed_at = $d['discussed'] ? ($tick->discussed_at ?? now()) : null;
        }
        if (array_key_exists('fixed', $d)) {
            $tick->fixed_at = $d['fixed'] ? ($tick->fixed_at ?? now()) : null;
        }
        if (array_key_exists('note', $d)) {
            $tick->note = filled($d['note']) ? trim($d['note']) : null;
        }

        if ($action) {
            if ($tick->discussed_at && ! $wasDiscussed) {
                // One follow-up record, in the action list's own log. Keep the chase date unless a new one was given.
                $this->asUser($request, 'followUp', $action, [
                    'body' => $tick->note ?: 'Discussed in Check-in',
                    'follow_up_date' => array_key_exists('follow_up_date', $d) ? $d['follow_up_date'] : $action->follow_up_date?->toDateString(),
                ]);
            }
            if ($tick->fixed_at && ! $wasFixed) {
                $this->asUser($request, 'update', $action, ['status' => 'Done']);
            }
        }

        if (! $tick->discussed_at && ! $tick->fixed_at && blank($tick->note)) {
            $tick->exists && $tick->delete();
            $out = null;
        } else {
            $tick->save();
            $out = ['discussed_at' => $tick->discussed_at?->toIso8601String(), 'fixed_at' => $tick->fixed_at?->toIso8601String(), 'note' => $tick->note];
        }

        return response()->json(['key' => $d['source'].':'.$d['source_id'], 'tick' => $out]);
    }

    /** Remembers how a person's / project's card looks now, so next time Check-in can show what changed. */
    public function seen(Request $request): JsonResponse
    {
        $d = $request->validate([
            'view' => ['required', Rule::in(['team', 'project'])],
            'name' => 'required|string|max:200',
            'weight' => 'required|numeric',
            'items' => 'present|array|max:500',
        ]);
        $row = PmCheckinSeen::query()->updateOrCreate(
            ['user_id' => $request->user()->id, 'view' => $d['view'], 'name' => $d['name']],
            ['weight' => $d['weight'], 'items' => $d['items'], 'seen_at' => now()],
        );

        return response()->json(['key' => $d['view'].':'.$d['name'], 'seen' => ['weight' => $row->weight, 'items' => $row->items, 'at' => $row->seen_at?->toIso8601String()]]);
    }

    /** Starts a new check-in: clears the Discussed tick on these items. Fixed ticks and the agreed notes stay. */
    public function reset(Request $request): JsonResponse
    {
        $d = $request->validate(['keys' => 'required|array|min:1|max:500', 'keys.*' => 'string|max:100']);
        $n = 0;
        foreach (PmCheckin::query()->where('user_id', $request->user()->id)->whereNotNull('discussed_at')->get() as $t) {
            if (in_array($t->source_type.':'.$t->source_id, $d['keys'], true)) {
                $t->update(['discussed_at' => null]);
                $n++;
            }
        }

        return response()->json(['cleared' => $n]);
    }

    private function asUser(Request $request, string $method, PmActionItem $item, array $body): void
    {
        $inner = Request::create('/', 'POST', $body);
        $inner->setUserResolver(fn () => $request->user());
        app(PmActionItemController::class)->{$method}($inner, $item);
    }
}
