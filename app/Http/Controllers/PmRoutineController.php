<?php

namespace App\Http\Controllers;

use App\Models\PmRoutineDay;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Saves the Daily Checklist ticks. The list of steps lives in the frontend (resources/js/lib/dailyRoutine.ts):
 * any well-formed item id is stored, and the page says which ids make the day complete. (The old fixed list of
 * step ids here silently dropped every tick it did not know, which is why ticks disappeared on reload.)
 */
class PmRoutineController extends Controller
{
    private const KEY = '/^[a-z0-9_]{1,40}$/';

    /** Ticks with this prefix belong to a running plan, not to one day: they stay until unticked. */
    private const CARRIED = 'plan_';

    /** How far back a queued, not-yet-sent tick may still be written. */
    private const LATE_DAYS = 7;

    /** Step ids of the earlier checklist, only to judge days saved before the page sent its own list. */
    private const LEGACY_STEPS = ['sync', 'decide', 'late', 'owners', 'qa', 'meetings', 'capacity', 'priorities', 'mid_requests', 'mid_blocked', 'mid_qa', 'eod_statuses', 'eod_standup', 'eod_report', 'eod_waiting', 'eod_tomorrow'];
    private const LEGACY_FRIDAY = ['fri_ideas', 'fri_balance', 'fri_health'];

    private function timezone(): string
    {
        return (string) config('pm.routine.timezone', 'Australia/Sydney');
    }

    private function today(): Carbon
    {
        return Carbon::today($this->timezone());
    }

    public function show(Request $request): JsonResponse
    {
        $userId = $request->user()->getKey();
        $today = $this->today();
        $day = $this->row($userId, $today->toDateString());
        $day->ticks = array_merge($this->carried($userId, $today->toDateString()), $day->ticks ?? []);

        $history = PmRoutineDay::query()
            ->where('user_id', $userId)
            ->whereDate('day', '<', $today->toDateString())
            ->orderByDesc('day')
            ->limit(20)
            ->get()
            ->filter(fn (PmRoutineDay $row) => $row->day->isWeekday())
            ->take(5)
            ->map(fn (PmRoutineDay $row) => $this->present($row))
            ->values();

        $streak = 0;
        foreach ($history as $row) {
            if ($row['skipped']) continue;
            if ($row['complete']) $streak++;
            else break;
        }
        // A day off neither adds to nor breaks the streak.
        if ($day->exists && ! $day->skipped && $this->complete($day)) {
            $streak++;
        }

        return response()->json([
            'user' => $userId,
            'timezone' => $this->timezone(),
            'day' => $this->present($day),
            'history' => $history,
            'streak' => $streak,
            'is_workday' => $today->isWeekday(),
        ]);
    }

    /**
     * `changes` are merged into the day, so two views or devices do not wipe each other's ticks.
     * `ticks` (the whole set, replacing what is stored) is still accepted.
     */
    public function save(Request $request): JsonResponse
    {
        $data = $request->validate([
            'day' => 'sometimes|date_format:Y-m-d',
            'ticks' => 'sometimes|array|max:300',
            'ticks.*' => 'boolean',
            'changes' => 'sometimes|array|max:300',
            'changes.*' => 'boolean',
            'required' => 'sometimes|array|max:300',
            'required.*' => ['string', 'regex:'.self::KEY],
            'priorities' => 'sometimes|array|max:3',
            'priorities.*' => 'nullable|string|max:160',
            'fresh' => 'sometimes|boolean',
            'skipped' => 'sometimes|boolean',
        ]);

        $today = $this->today();
        $day = $data['day'] ?? $today->toDateString();
        if ($day > $today->toDateString() || $day < $today->copy()->subDays(self::LATE_DAYS)->toDateString()) {
            return response()->json(['message' => 'That day can no longer be edited.'], 422);
        }

        $userId = $request->user()->getKey();
        $row = DB::transaction(function () use ($data, $day, $userId) {
            // Two first saves at the same moment would clash on the unique day; the page simply sends again.
            $row = $this->row($userId, $day, lock: true);
            if (! $row->exists) $row->ticks = $this->carried($userId, $day);

            if (array_key_exists('ticks', $data)) $row->ticks = $this->clean($data['ticks']);
            if (array_key_exists('changes', $data)) $row->ticks = array_merge($row->ticks ?? [], $this->clean($data['changes']));
            if (! empty($data['required'])) $row->summary = array_merge($row->summary ?? [], ['required' => array_values(array_unique($data['required']))]);
            if (array_key_exists('priorities', $data)) $row->priorities = array_slice(array_map(fn ($v) => trim((string) $v), $data['priorities']), 0, 3);
            if (array_key_exists('fresh', $data)) $row->fresh = $data['fresh'];
            if (array_key_exists('skipped', $data)) $row->skipped = $data['skipped'];
            $row->save();

            return $row;
        });

        return response()->json(['day' => $this->present($row)]);
    }

    public function catchUp(Request $request, string $day): JsonResponse
    {
        $data = $request->validate([
            'ticks' => 'required|array|max:300',
            'ticks.*' => 'boolean',
        ]);
        try {
            $date = Carbon::createFromFormat('!Y-m-d', $day, $this->timezone());
        } catch (\Throwable) {
            return response()->json(['message' => 'Invalid routine date.'], 422);
        }
        if (! $date || $date->toDateString() !== $day || $date->greaterThanOrEqualTo($this->today())) {
            return response()->json(['message' => 'Catch-up is only available for a previous day.'], 422);
        }

        $row = $this->row($request->user()->getKey(), $day);
        if ($row->skipped) return response()->json(['message' => 'This day was marked as a day off.'], 422);
        $row->ticks = array_merge($row->ticks ?? [], $this->clean($data['ticks']));
        $row->summary = array_merge($row->summary ?? [], ['caught_up_at' => now()->toIso8601String()]);
        $row->save();

        return response()->json(['day' => $this->present($row)]);
    }

    private function row(int|string $userId, string $day, bool $lock = false): PmRoutineDay
    {
        return PmRoutineDay::query()
            ->where('user_id', $userId)
            ->whereDate('day', $day)
            ->when($lock, fn ($q) => $q->lockForUpdate())
            ->first() ?? new PmRoutineDay(['user_id' => $userId, 'day' => $day]);
    }

    /** Keep only well-formed ids, as real booleans. */
    private function clean(array $ticks): array
    {
        return collect($ticks)
            ->filter(fn ($value, $key) => preg_match(self::KEY, (string) $key) === 1)
            ->map(fn ($value) => (bool) $value)
            ->all();
    }

    /** The running plan's ticks as they stood on the last day before $day that had any. */
    private function carried(int|string $userId, string $day): array
    {
        $rows = PmRoutineDay::query()
            ->where('user_id', $userId)
            ->whereDate('day', '<', $day)
            ->orderByDesc('day')
            ->limit(60)
            ->get();
        foreach ($rows as $row) {
            $plan = array_filter($row->ticks ?? [], fn ($key) => str_starts_with((string) $key, self::CARRIED), ARRAY_FILTER_USE_KEY);
            if ($plan) return $plan;
        }

        return [];
    }

    private function required(PmRoutineDay $row): array
    {
        $sent = $row->summary['required'] ?? [];
        if ($sent) return $sent;
        $date = $row->day ? Carbon::parse($row->day) : $this->today();

        return array_merge(self::LEGACY_STEPS, $date->isFriday() ? self::LEGACY_FRIDAY : []);
    }

    private function missed(PmRoutineDay $row): array
    {
        $ticks = $row->ticks ?? [];

        return array_values(array_filter($this->required($row), fn ($id) => ! ($ticks[$id] ?? false)));
    }

    private function complete(PmRoutineDay $row): bool
    {
        return ! $row->skipped && $this->missed($row) === [];
    }

    private function present(PmRoutineDay $row): array
    {
        return [
            'day' => $row->day?->toDateString(),
            'exists' => $row->exists,
            'ticks' => (object) ($row->ticks ?? []),
            'priorities' => $row->priorities ?? [],
            'fresh' => (bool) $row->fresh,
            'skipped' => (bool) $row->skipped,
            'missed' => $row->skipped ? [] : $this->missed($row),
            'complete' => $this->complete($row),
        ];
    }
}
