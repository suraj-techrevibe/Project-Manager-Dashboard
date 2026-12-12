<?php

namespace App\Services\Pm;

use App\Models\PmActionItem;
use App\Models\PmBusiness;
use App\Models\PmCard;
use App\Models\PmCheckin;
use App\Models\PmCheckinSeen;
use App\Models\PmInvestigation;
use App\Models\PmIntake;
use App\Models\PmQaIssue;
use App\Models\PmQaTaskReview;
use App\Services\Pm\Checkin\CheckinBuilder;
use App\Services\Pm\Checkin\CheckinMatcher;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * Read-only briefing for the Check-in page. Gathers what the app already holds (tasks, sub-tasks, action list,
 * meeting follow-ups, investigations, QA, requests), turns each into a raw item with risk facts, and hands them
 * to CheckinBuilder. It never writes to Taskmandu or to any existing table.
 */
class CheckinService
{
    private ?array $staffCache = null;

    public function __construct(
        private FlagService $flags,
        private MeetingFollowUpService $meetings,
        private TaskmanduSync $taskmandu,
    ) {}

    public function payload(int $userId): array
    {
        $today = now()->startOfDay();
        $tasks = $this->tasks($today);
        [$tasks, $qa] = $this->mergeQa($tasks, $this->qa());
        $raw = array_merge(
            $tasks,
            $this->subtasks(),
            $this->actionItems($userId, $today),
            $this->meetingItems(),
            $this->investigations($today),
            $qa,
            $this->requests($today),
        );

        $workload = collect($this->flags->workload($this->staff()))->keyBy('name')->all();
        $counts = $this->projectCounts();
        $people = array_values(array_unique(array_merge($this->staff() ? array_column($this->staff(), 'name') : [], array_keys($workload))));
        $projects = array_values(array_unique(array_merge(
            array_keys($counts),
            PmBusiness::query()->pluck('name')->all(),
        )));

        $data = CheckinBuilder::build($raw, $people, $projects, $workload, $counts);

        // Before `php artisan migrate` has created pm_checkins the page still works, just without ticks.
        $ticks = [];
        $seen = [];
        try {
            foreach (PmCheckinSeen::query()->where('user_id', $userId)->get() as $r) {
                $seen[$r->view.':'.$r->name] = ['weight' => $r->weight, 'items' => $r->items ?? [], 'at' => $r->seen_at?->toIso8601String()];
            }
            $ticks = PmCheckin::query()->where('user_id', $userId)->get()->mapWithKeys(fn (PmCheckin $t) => [$t->source_type.':'.$t->source_id => [
                'discussed_at' => $t->discussed_at?->toIso8601String(), 'fixed_at' => $t->fixed_at?->toIso8601String(), 'note' => $t->note, 'note_at' => $t->updated_at?->toIso8601String(),
            ]])->all();
        } catch (\Throwable $e) {
            report($e);
        }

        return $data + ['ticks' => (object) $ticks, 'seen' => (object) $seen, 'generated_at' => now()->toIso8601String()];
    }

    /** @return array<int, array{name: string}> */
    private function staff(): array
    {
        if ($this->staffCache !== null) {
            return $this->staffCache;
        }
        $staff = Cache::get('pm.employees');
        if ($staff === null && $this->taskmandu->configured()) {
            try {
                $staff = $this->taskmandu->listEmployees();
                Cache::put('pm.employees', $staff, 600);
            } catch (\Throwable $e) {
                report($e);
                $staff = [];
            }
        }

        return $this->staffCache = (array) $staff;
    }

    private function days(?Carbon $from, Carbon $to): ?int
    {
        return $from ? (int) $from->copy()->startOfDay()->diffInDays($to, true) : null;
    }

    private function tasks(Carbon $today): array
    {
        $flags = $this->flags->all()->groupBy('card_id');
        $nudges = $this->flags->nudgesByCard();
        $flagged = $flags->filter(fn ($f) => $f->pluck('type')->contains('subtasks_incomplete'))->keys();

        $cards = PmCard::query()
            ->where(fn ($q) => $q->where(fn ($o) => $o->whereNotIn('status', ['Completed', 'Cancelled'])->orWhereNull('status'))
                ->orWhere('review_status', 'PENDING')
                ->orWhereIn('id', $flagged))
            ->get();

        return $cards->map(function (PmCard $c) use ($flags, $nudges, $today) {
            $types = ($flags->get($c->id) ?? collect())->pluck('type')->all();
            $snoozed = $c->snoozed_until && $c->snoozed_until->gte($today);
            $open = ! in_array($c->status, ['Completed', 'Cancelled'], true) || strtoupper((string) $c->review_status) === 'PENDING';
            // Waiting for review = the QA section, never the risky list: no risk reasons, just its own group.
            $inReview = stripos((string) $c->status, 'review') !== false || ($c->status === 'Completed' && strtoupper((string) $c->review_status) === 'PENDING');
            $f = [];
            if (! $snoozed && ! $inReview) {
                $f['overdue_days'] = in_array('overdue', $types, true) && $c->due_at ? $this->days($c->due_at, $today) : null;
                $f['blocked'] = in_array('blocked', $types, true);
                $f['stuck_days'] = in_array('stuck', $types, true) ? $this->days($c->last_activity_at, now()) : null;
                $f['unassigned'] = in_array('unassigned', $types, true);
                $f['subtasks_incomplete'] = in_array('subtasks_incomplete', $types, true);
                $f['due_in_days'] = $open && $c->due_at && $c->due_at->gte($today) ? $this->days($today, $c->due_at) : null;
                $f['no_estimate'] = $open && $c->assignee && ! $c->estimated_hours;
            }

            return [
                'source' => 'task', 'source_id' => $c->task_id ?: $c->id, 'title' => (string) $c->title,
                'people' => $c->assignee ? [$c->assignee] : [], 'project' => $c->project_name,
                'due' => $c->due_at?->toDateString(), 'since' => ($c->due_at ?? $c->last_activity_at)?->toDateString(),
                'facts' => $f,
                'hint' => $inReview ? 'qa' : ($c->status === 'In Progress' ? 'in_progress' : 'other'),
                'nudged_at' => $nudges[$c->id] ?? null, 'url' => $c->url,
                'detail' => $inReview ? 'In Review' : $c->status,
                'task_ref' => $c->project_id && $c->task_id ? ['project_id' => (string) $c->project_id, 'task_id' => (string) $c->task_id] : null,
            ];
        })->all();
    }

    private function subtasks(): array
    {
        return array_map(fn (array $s) => [
            'source' => 'subtask', 'source_id' => $s['subtask_id'] ?: $s['id'],
            'title' => $s['title'].($s['parent_title'] ? ' (in '.$s['parent_title'].')' : ''),
            'people' => $s['assignee'] ? [$s['assignee']] : [], 'project' => $s['project_name'],
            'due' => $s['parent_due_at'], 'since' => $s['parent_due_at'],
            'facts' => ['blocked' => in_array('blocked', $s['issues'], true), 'unassigned' => in_array('unassigned', $s['issues'], true)],
            'hint' => 'other', 'detail' => $s['status'],
            'task_ref' => ! empty($s['project_id']) && ! empty($s['task_id']) ? ['project_id' => (string) $s['project_id'], 'task_id' => (string) $s['task_id']] : null,
        ], $this->flags->subtasks());
    }

    /** Only what the boss is chasing: waiting on someone, or with a follow-up date. Plain notes and ideas stay out. */
    private function actionItems(int $userId, Carbon $today): array
    {
        return PmActionItem::query()->where('user_id', $userId)->whereIn('status', ['Open', 'Waiting'])
            ->whereIn('kind', ['Action', 'Follow-up'])
            ->where(fn ($q) => $q->where('status', 'Waiting')->orWhereNotNull('follow_up_date')->orWhereNotNull('waiting_for'))
            ->get()->map(function (PmActionItem $a) use ($today) {
                $waiting = $a->status === 'Waiting' || filled($a->waiting_for);
                $since = $a->last_followed_up_at ?? $a->updated_at;

                return [
                    'source' => 'action', 'source_id' => $a->id, 'title' => (string) $a->title,
                    'people' => filled($a->waiting_for) ? [$a->waiting_for] : [],
                    'project' => filled($a->project_name) ? $a->project_name : $a->business,
                    'due' => $a->follow_up_date?->toDateString() ?? $a->due_date?->toDateString(),
                    'since' => $since?->toDateString(),
                    'facts' => [
                        'followup_reached' => $a->follow_up_date && $a->follow_up_date->lte($today),
                        'waiting_days' => $waiting ? $this->days($since, $today) : null,
                    ],
                    'hint' => $waiting ? 'waiting' : 'other',
                    'followed_up_at' => $a->last_followed_up_at?->toIso8601String(), 'detail' => $a->status,
                ];
            })->all();
    }

    private function meetingItems(): array
    {
        $latest = $this->meetings->latest();
        $out = [];
        foreach ($latest['items'] ?? [] as $n => $i) {
            if ($i['state'] !== 'not_pushed') {
                continue; // pushed ones are already tasks
            }
            $out[] = [
                'source' => 'meeting', 'source_id' => ($latest['meeting']['id'] ?? 'm').'-'.$n, 'title' => (string) $i['requirement'],
                'people' => array_filter([$i['owner']]), 'project' => $i['project'], 'due' => $i['due'], 'since' => $i['due'],
                'facts' => ['meeting_not_pushed' => true], 'hint' => 'other', 'detail' => 'From the last meeting',
            ];
        }

        return $out;
    }

    private function investigations(Carbon $today): array
    {
        return PmInvestigation::query()->whereNotIn('status', ['reviewed', 'completed'])->get()->map(function (PmInvestigation $i) use ($today) {
            $late = $i->due_date && $i->due_date->lt($today) ? $this->days($i->due_date, $today) : null;

            return [
                'source' => 'investigation', 'source_id' => $i->id, 'title' => 'Investigation: '.$i->project_name,
                'people' => [$i->developer_name], 'project' => $i->project_name,
                'due' => $i->due_date?->toDateString(), 'since' => $i->due_date?->toDateString() ?? $i->assigned_on?->toDateString(),
                'facts' => ['overdue_days' => $late, 'awaiting_verification' => $i->status === 'awaiting_review'],
                'hint' => in_array($i->status, ['in_progress', 'returned'], true) ? 'in_progress' : 'other',
                'detail' => str_replace('_', ' ', $i->status),
            ];
        })->all();
    }

    /**
     * A QA review of a task and the task itself are one piece of work, so only the task is listed.
     * If the QA review failed, that failure is added to the task row.
     *
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array<string, mixed>>}
     */
    private function mergeQa(array $tasks, array $qa): array
    {
        $byTask = [];
        $byTitle = [];
        foreach ($tasks as $i => $t) {
            $byTask[(string) $t['source_id']] = $i;
            $byTitle[CheckinMatcher::norm($t['title']).'|'.CheckinMatcher::norm((string) $t['project'])] = $i;
        }
        $rest = [];
        foreach ($qa as $q) {
            $i = $q['qa_task_id'] !== null && $q['qa_task_id'] !== '' ? ($byTask[$q['qa_task_id']] ?? null) : null;
            // No task id match (older reviews): the same title in the same project is the same work.
            if ($i === null && $q['source'] === 'qa_review') {
                $i = $byTitle[CheckinMatcher::norm(preg_replace('/^QA:\s*/i', '', $q['title'])).'|'.CheckinMatcher::norm((string) $q['project'])] ?? null;
            }
            if ($i === null) {
                $rest[] = $q;

                continue;
            }
            if (! empty($q['facts']['qa_failed'])) {
                $tasks[$i]['facts']['qa_failed'] = true;
                $tasks[$i]['hint'] = 'other';
                $tasks[$i]['detail'] = 'Failed QA';
            }
        }

        return [$tasks, $rest];
    }

    private function qa(): array
    {
        $out = [];
        $row = function (string $src, $m, string $title, ?string $person, ?string $project) use (&$out) {
            $stage = $m->qa_stage ?: ($src === 'qa_issue' ? QaStage::fromIssueStatus($m->status) : QaStage::fromReviewStatus($m->qa_status ?: 'Awaiting QA'));
            if ($stage === QaStage::PASSED) {
                return;
            }
            $out[] = [
                'source' => $src, 'source_id' => $m->id, 'title' => 'QA: '.$title, 'people' => array_filter([$person]), 'project' => $project,
                'due' => null, 'since' => ($m->triggered_at ?? $m->created_at)?->toDateString(),
                'facts' => ['qa_failed' => $stage === QaStage::FAILED],
                'hint' => 'qa', 'detail' => $stage, 'qa_task_id' => $src === 'qa_review' ? (string) $m->task_id : null,
            ];
        };
        foreach (PmQaTaskReview::query()->get() as $r) {
            $row('qa_review', $r, (string) $r->task_title, $r->assignee, $r->project_name ?: $r->business);
        }
        foreach (PmQaIssue::query()->get() as $i) {
            $row('qa_issue', $i, (string) $i->title, $i->assignee, $i->project_name ?: $i->business);
        }

        return $out;
    }

    /** Requests have no assignee, so they only show up by project. */
    private function requests(Carbon $today): array
    {
        return PmIntake::query()->with('business')->where('kind', 'request')
            ->whereIn('status', ['received', 'needs_clarification', 'in_review', 'approved'])->get()
            ->map(fn (PmIntake $i) => [
                'source' => 'request', 'source_id' => $i->id, 'title' => 'Request: '.$i->title, 'people' => [],
                'project' => $i->linked_project_name ?: $i->business?->name,
                'due' => $i->requested_due_at?->toDateString(), 'since' => $i->requested_due_at?->toDateString() ?? $i->created_at?->toDateString(),
                'facts' => ['request_late' => $i->requested_due_at && $i->requested_due_at->lt($today)],
                'hint' => 'waiting', 'detail' => str_replace('_', ' ', $i->status),
            ])->all();
    }

    /** @return array<string, array{open: int, done: int, total: int}> */
    private function projectCounts(): array
    {
        $out = [];
        foreach (PmCard::query()->whereNotNull('project_name')->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'Cancelled'))->get(['project_name', 'status', 'review_status']) as $c) {
            $done = $c->status === 'Completed' && strtoupper((string) $c->review_status) !== 'PENDING';
            $o = $out[$c->project_name] ?? ['open' => 0, 'done' => 0, 'total' => 0];
            $o['total']++;
            $done ? $o['done']++ : $o['open']++;
            $out[$c->project_name] = $o;
        }

        return $out;
    }
}
