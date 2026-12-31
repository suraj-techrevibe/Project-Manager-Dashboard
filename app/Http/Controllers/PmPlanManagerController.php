<?php

namespace App\Http\Controllers;

use App\Models\PmCard;
use App\Models\PmPlanWorkspace;
use App\Services\Pm\TaskmanduSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Plan manager. Plans, costs and proposals are private records saved here.
 * Nothing reaches Taskmandu until the PM presses Send, and only for people who exist in Taskmandu.
 */
class PmPlanManagerController extends Controller
{
    private const LISTS = ['staff', 'exp', 'projects', 'tasks', 'plans', 'requests'];

    public function show(): JsonResponse
    {
        return response()->json($this->present(PmPlanWorkspace::current()));
    }

    /**
     * Open Taskmandu tasks (from the local mirror) that staff are already working on.
     * The Plan manager adds these to each person's load and can import them into a plan.
     */
    public function external(): JsonResponse
    {
        $cards = PmCard::query()
            ->whereNotNull('task_id')
            // Taskmandu keeps a submitted task as Completed until review is approved, so those still count as open work.
            ->where(fn ($q) => $q->whereNotIn('status', ['Completed', 'Cancelled'])->orWhere(fn ($x) => $x->where('status', 'Completed')->where('review_status', 'PENDING')))
            ->orderBy('due_at')
            ->limit(3000)
            ->get(['id', 'task_id', 'project_id', 'project_name', 'title', 'assignee', 'due_at', 'estimated_hours', 'status', 'review_status', 'tags', 'priority', 'url']);

        return response()->json(['cards' => $cards->map(fn (PmCard $c) => ['archived' => $c->archived_at !== null, 
            'task_id' => (string) $c->task_id,
            'project_id' => $c->project_id,
            'project_name' => $c->project_name,
            'title' => $c->title,
            'assignee' => $c->assignee,
            'due' => $c->due_at?->toDateString(),
            'hours' => (float) $c->estimated_hours,
            'status' => $this->shownStatus($c),
            'review' => strtoupper((string) $c->review_status),
            'priority' => $c->priority,
            'url' => $c->url,
        ])->values()]);
    }

    /** Replaces the whole workspace. The revision the page loaded must still be current. */
    public function save(Request $request): JsonResponse
    {
        $data = $request->validate([
            'revision' => 'required|integer|min:1',
            'doc' => 'required|array',
            'doc.sizes' => 'required|array',
            'doc.addon' => 'required|array',
            'doc.staff' => 'present|array|max:300',
            'doc.exp' => 'present|array|max:100',
            'doc.projects' => 'present|array|max:300',
            'doc.tasks' => 'present|array|max:3000',
            'doc.requests' => 'present|array|max:500',
            'doc.plans' => 'present|array|max:500',
        ]);
        abort_if(strlen(json_encode($request->input('doc'))) > 3_000_000, 413, 'This workspace is too large to save.');

        $workspace = DB::transaction(function () use ($data, $request) {
            $row = PmPlanWorkspace::query()->lockForUpdate()->first() ?? PmPlanWorkspace::current();
            abort_if($row->revision !== (int) $data['revision'], 409, 'This was changed somewhere else. Reload to see the latest.');
            $row->update(['data' => $this->clean($request->input('doc')), 'revision' => $row->revision + 1]);

            return $row->fresh();
        });

        return response()->json($this->present($workspace, false));
    }

    /**
     * Deletes tasks in Taskmandu after they were deleted in the Plan manager.
     * Only ids the workspace no longer holds are accepted, so a task still in the plan can never be removed from here.
     */
    public function deleteTasks(Request $request, TaskmanduSync $sync): JsonResponse
    {
        $data = $request->validate([
            'items' => 'required|array|min:1|max:50',
            'items.*.tmid' => 'required|string|max:100',
            'items.*.project_id' => 'nullable|string|max:100',
        ]);

        $held = collect(PmPlanWorkspace::current()->data['tasks'] ?? [])->pluck('tmid')->filter()->map(fn ($id) => (string) $id)->all();
        $results = [];
        foreach ($data['items'] as $item) {
            $tmid = (string) $item['tmid'];
            if (in_array($tmid, $held, true)) {
                $results[] = ['tmid' => $tmid, 'ok' => false, 'error' => 'That task is still in the Plan manager.'];

                continue;
            }
            try {
                $sync->deletePushedTask($tmid, $item['project_id'] ?? null);
                $results[] = ['tmid' => $tmid, 'ok' => true, 'error' => null];
            } catch (Throwable $e) {
                // Already gone in Taskmandu counts as done.
                $gone = (bool) preg_match('/\(404\)|not found/i', $e->getMessage());
                $results[] = ['tmid' => $tmid, 'ok' => $gone, 'error' => $gone ? null : $e->getMessage()];
            }
        }
        try {
            $sync->run();
        } catch (Throwable) {
            // The mirror catches up on the next refresh.
        }

        return response()->json(['results' => $results] + $this->present(PmPlanWorkspace::current(), false));
    }

    /**
     * Creates the chosen tasks and their subtasks in Taskmandu. A task that was sent before is updated in place.
     * Tasks for people typed in by hand, and projects not linked to Taskmandu, are reported and left alone.
     */
    public function send(Request $request, PmMeetingTicketController $publisher, TaskmanduSync $sync): JsonResponse
    {
        $data = $request->validate(['task_ids' => 'required|array|min:1|max:100', 'task_ids.*' => 'integer']);

        $row = PmPlanWorkspace::current();
        $doc = $row->data;
        $staff = collect($doc['staff'])->keyBy('id');
        $projects = collect($doc['projects'])->keyBy('id');

        // Refresh the local mirror first, so a task already in Taskmandu is recognised, linked and never created twice.
        try {
            $sync->run();
        } catch (Throwable) {
            // Matching falls back to the last mirror.
        }
        // Projects that only exist here are created in Taskmandu first (reusing a Taskmandu project of the same name), so their tasks can be sent.
        $projectErrors = [];
        $needed = collect($data['task_ids'])->map(fn ($id) => collect($doc['tasks'])->first(fn ($t) => (int) $t['id'] === (int) $id))
            ->filter(fn ($t) => $t && trim((string) $t['title']) !== '' && ! in_array($t['st'] ?? 'todo', ['cancelled', 'archived'], true) && empty($t['tmid']))
            ->pluck('pid')->unique()->filter(fn ($pid) => empty($projects->get($pid)['taskmandu_project_id'] ?? null));
        if ($needed->isNotEmpty()) {
            try {
                $existing = collect($sync->listProjects());
            } catch (Throwable) {
                $existing = collect();
            }
            foreach ($needed as $pid) {
                $pi = collect($doc['projects'])->search(fn ($p) => (int) $p['id'] === (int) $pid);
                if ($pi === false) {
                    continue;
                }
                $name = trim((string) $doc['projects'][$pi]['name']);
                try {
                    $found = $existing->first(fn ($p) => mb_strtolower(trim((string) ($p['name'] ?? ''))) === mb_strtolower($name));
                    $doc['projects'][$pi]['taskmandu_project_id'] = $found['_id'] ?? $sync->createProject($name, (string) ($doc['projects'][$pi]['sum'] ?? ''));
                } catch (Throwable $e) {
                    $projectErrors[$pid] = 'Could not create the project "'.$name.'" in Taskmandu: '.$e->getMessage();
                }
            }
            $projects = collect($doc['projects'])->keyBy('id');
        }

        $matches = $this->matches($doc);

        $payload = [];
        $map = [];
        $results = [];
        foreach ($data['task_ids'] as $taskId) {
            $index = collect($doc['tasks'])->search(fn ($t) => (int) $t['id'] === (int) $taskId);
            if ($index === false) {
                continue;
            }
            $task = $doc['tasks'][$index];
            if (! empty($matches[(string) $task['id']])) {
                $m = $matches[(string) $task['id']];
                $doc['tasks'][$index]['tmid'] = $m['task_id'];
                $doc['tasks'][$index]['sent_at'] = now()->toIso8601String();
                $doc['tasks'][$index]['send_error'] = null;
                $results[] = ['task_id' => $task['id'], 'ok' => true, 'error' => null, 'action' => 'linked', 'status' => $m['status']];

                continue;
            }
            $project = $projects->get($task['pid']);
            $person = $staff->get($task['who'] ?? '') ?? $this->employeePerson($task['who'] ?? '');
            $why = match (true) {
                ! trim((string) $task['title']) => 'Add a task title first.',
                isset($projectErrors[$task['pid']]) => $projectErrors[$task['pid']],
                ! $project || empty($project['taskmandu_project_id']) => 'This task has no project.',
                ! $person || empty($person['employee_id']) => 'This person is not in Taskmandu, so the task stays here only.',
                empty($task['due']) => 'Choose a due date first.',
                ! empty($task['imported']) && ! ($request->boolean('update') && ! empty($task['tmid'])) => 'This task already exists in Taskmandu. Open it and use Update to change it.',
                in_array($task['st'] ?? 'todo', ['cancelled', 'archived'], true) => 'Cancelled and archived tasks are not sent.',
                default => null,
            };
            if ($why) {
                $results[] = ['task_id' => $task['id'], 'ok' => false, 'error' => $why];

                continue;
            }

            $due = $task['due'];
            $hours = collect($task['subs'])->sum(fn ($s) => (float) ($s['hrs'] ?? 0));
            $payload[] = [
                'title' => trim($task['title']),
                'description' => (string) ($task['desc'] ?? ''),
                'level' => null,
                'estimate_hours' => $hours ?: null,
                'priority' => $task['pri'] ?? 'Medium',
                'assignee_employee_id' => $person['employee_id'],
                'due_date' => $due,
                'project_id' => $project['taskmandu_project_id'],
                'project_name' => $project['name'],
                'project_confirmed' => true,
                'existing_task_id' => ! empty($task['tmid']) ? (string) $task['tmid'] : null,
                'keep_description' => ! empty($task['imported']) && trim((string) ($task['desc'] ?? '')) === '',
                'subtasks' => collect($task['subs'])->filter(fn ($s) => trim((string) ($s['title'] ?: $s['phase'])) !== '' && ! (! empty($task['imported']) && ($s['phase'] ?? '') === 'Build' && trim((string) ($s['title'] ?? '')) === trim((string) $task['title'])))->map(fn ($s) => [
                    'title' => trim(($s['phase'] ?? '').': '.($s['title'] ?: ($s['phase'] ?? ''))),
                    'assignee_employee_id' => $person['employee_id'],
                    'due_date' => $due,
                    'existing_subtask_id' => $s['tmsid'] ?? null,
                    'follow_owner' => true,
                ])->values()->all(),
                // Subtasks this task was linked to before and no longer has.
                'removed_subtask_ids' => empty($task['tmid']) ? [] : array_values(array_diff($task['tm_subs'] ?? [], array_filter(array_column($task['subs'], 'tmsid')))),
            ];
            $map[] = $index;
        }

        if ($payload) {
            try {
                $publication = $publisher->publishTickets($payload, \App\Support\PmAssignedBy::name($request, 'PM'), (bool) $request->boolean('update'));
                // Read the sent tasks back, so subtask ids are known and other screens show the change now.
                // A failure here must not turn a successful send into a reported failure.
                try {
                    collect($publication['results'])->where('ok', true)->map(fn ($r) => $payload[$r['index']]['project_id'] ?? null)
                        ->filter()->unique()->each(fn ($pid) => $sync->refreshProject((string) $pid));
                } catch (Throwable $e) {
                    report($e);
                }
                foreach ($publication['results'] as $result) {
                    $index = $map[$result['index']];
                    $task = &$doc['tasks'][$index];
                    if (! empty($result['ok'])) {
                        $task['tmid'] = $result['task_id'] ?? null;
                        $task['sent_at'] = now()->toIso8601String();
                        $task['send_error'] = null;
                        $this->linkSubtasks($task);
                    } else {
                        $task['send_error'] = $result['error'] ?? 'Taskmandu refused this task.';
                    }
                    $results[] = ['task_id' => $task['id'], 'ok' => ! empty($result['ok']), 'error' => $result['error'] ?? null, 'action' => $result['action'] ?? null, 'status' => $result['status'] ?? null, 'kept' => $result['subtasks_kept'] ?? []];
                    unset($task);
                }
            } catch (Throwable $e) {
                foreach ($map as $index) {
                    $results[] = ['task_id' => $doc['tasks'][$index]['id'], 'ok' => false, 'error' => 'Taskmandu could not be reached: '.$e->getMessage()];
                }
            }
        }

        $row->update(['data' => $doc, 'revision' => $row->revision + 1]);

        return response()->json(['results' => $results] + $this->present($row->fresh()));
    }

    /** Remember which Taskmandu subtask each plan subtask is, so a later rename or removal reaches the right one. */
    private function linkSubtasks(array &$task): void
    {
        $remote = \App\Models\PmSubtask::query()->where('task_id', (string) ($task['tmid'] ?? ''))->orderBy('id')->get(['subtask_id', 'title']);
        if ($remote->isEmpty()) {
            return;
        }
        $norm = fn ($s) => mb_strtolower(trim((string) $s));
        $free = $remote->keyBy(fn ($r) => (string) $r->subtask_id);
        foreach ($task['subs'] as &$s) {
            if (! empty($s['tmsid']) && $free->has($s['tmsid'])) {
                $free->forget($s['tmsid']);
            } else {
                unset($s['tmsid']);
            }
        }
        unset($s);
        foreach ($task['subs'] as &$s) {
            if (! empty($s['tmsid'])) {
                continue;
            }
            $title = $s['title'] ?: ($s['phase'] ?? '');
            $names = [$norm(($s['phase'] ?? '').': '.$title), $norm($title)];
            $hit = $free->first(fn ($r) => in_array($norm($r->title), $names, true));
            if ($hit) {
                $s['tmsid'] = (string) $hit->subtask_id;
                $free->forget($s['tmsid']);
            }
        }
        unset($s);
        $task['tm_subs'] = array_values(array_filter(array_column($task['subs'], 'tmsid')));
    }

    /** Staff typed in by hand have ids like "c:3". Any other id is a Taskmandu employee id. */
    private function employeePerson(string $id): ?array
    {
        return $id !== '' && ! str_starts_with($id, 'c:') ? ['employee_id' => $id] : null;
    }

    private function present(PmPlanWorkspace $row, bool $withDoc = true): array
    {
        $out = ['revision' => $row->revision, 'live' => $this->live($row->data), 'matches' => $this->matches($row->data)];
        if ($withDoc) {
            $out['doc'] = $row->data;
        }

        return $out;
    }

    /**
     * Plan tasks that are not linked yet but already exist in Taskmandu (same project, same title, any status).
     * Keyed by the plan task id, so the screen can show them as already pushed and never send them again.
     */
    private function matches(array $doc): array
    {
        $projectIds = collect($doc['projects'] ?? [])->pluck('taskmandu_project_id')->filter()->unique()->values();
        if ($projectIds->isEmpty()) {
            return [];
        }
        $norm = fn ($s) => mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', (string) $s)));
        $byProject = PmCard::query()->whereIn('project_id', $projectIds)->whereNotNull('task_id')->get()->groupBy('project_id')
            ->map(fn ($cards) => $cards->groupBy(fn (PmCard $c) => $norm($c->title)));
        $names = collect($doc['staff'] ?? [])->mapWithKeys(fn ($s) => [(string) ($s['id'] ?? '') => $norm($s['name'] ?? '')]);
        $projects = collect($doc['projects'])->keyBy('id');
        $out = [];
        foreach ($doc['tasks'] ?? [] as $t) {
            if (! empty($t['tmid']) || ! empty($t['imported']) || ! trim((string) ($t['title'] ?? ''))) {
                continue;
            }
            $pid = $projects->get($t['pid'])['taskmandu_project_id'] ?? null;
            // Same title is not enough: it must be the same person's task (a task with no owner matches only when it is the sole one).
            $cands = $pid ? ($byProject->get($pid)?->get($norm($t['title'])) ?? collect()) : collect();
            $who = $t['who'] ?? null; $want = $who ? [(string) $who, $names->get((string) $who, '')] : [];
            $c = $cands->first(fn (PmCard $x) => $who
                ? ($norm($x->assignee) === '' || in_array($norm($x->assignee), array_map($norm, $want), true))
                : $cands->count() === 1);
            if ($c) {
                $out[(string) $t['id']] = ['task_id' => (string) $c->task_id, 'status' => $this->shownStatus($c), 'review' => strtoupper((string) $c->review_status), 'due' => $c->due_at?->toDateString(), 'assignee' => $c->assignee, 'url' => $c->url, 'subtasks' => (int) $c->subtasks_count, 'done' => (int) ($c->subtasks_completed_count ?? 0)];
            }
        }

        return $out;
    }

    /**
     * The status to show for a mirrored task. Same rule as the QA center: a task submitted for review (Completed + review pending,
     * or the status/tag QA watches) is "In Review", not Completed.
     */
    private function shownStatus(PmCard $c): string
    {
        return app(\App\Services\Pm\TaskQaInboxService::class)->triggerLabel($c) !== null ? 'In Review' : (string) $c->status;
    }

    /** Current Taskmandu status of every task that was sent, from the local mirror (refreshed every five minutes). */
    private function live(array $doc): array
    {
        $ids = collect($doc['tasks'] ?? [])->pluck('tmid')->filter()->unique()->values();
        if ($ids->isEmpty()) {
            return [];
        }

        $subs = \App\Models\PmSubtask::query()->whereIn('task_id', $ids)->orderBy('id')->get()->groupBy('task_id');
        // QA Center verdicts and remarks live in this database, not in Taskmandu comments, so they are passed along for the task editor.
        $qa = \App\Models\PmQaTaskReview::query()->whereIn('task_id', $ids)->get()->keyBy(fn ($r) => (string) $r->task_id);

        return PmCard::query()->whereIn('task_id', $ids)->get()->mapWithKeys(fn (PmCard $c) => [
            (string) $c->task_id => ['title' => (string) $c->title, 'archived' => $c->archived_at !== null, 'hours' => (float) $c->estimated_hours, 'desc' => (string) ($c->description ?? ''), 'pri' => $c->priority, 'subs' => ($subs[(string) $c->task_id] ?? collect())->map(fn ($u) => ['id' => (string) $u->subtask_id, 'title' => (string) $u->title, 'done' => $u->status === 'Completed'])->values()->all(), 'status' => $this->shownStatus($c), 'review' => strtoupper((string) $c->review_status), 'due' => $c->due_at?->toDateString(), 'assignee' => $c->assignee, 'url' => $c->url, 'subtasks' => (int) $c->subtasks_count, 'done' => (int) ($c->subtasks_completed_count ?? 0),
                'qa' => ($r = $qa->get((string) $c->task_id)) && filled($r->qa_remarks) ? ['code' => $r->qa_code, 'stage' => $r->qa_stage, 'remarks' => $r->qa_remarks, 'at' => $r->updated_at?->toIso8601String()] : null],
        ])->all();
    }

    private function clean(array $doc): array
    {
        $out = PmPlanWorkspace::blank();
        foreach ($doc as $key => $value) {
            if (array_key_exists($key, $out)) {
                $out[$key] = $value;
            }
        }
        foreach (self::LISTS as $list) {
            $out[$list] = array_values($out[$list] ?? []);
        }

        return $out;
    }
}
