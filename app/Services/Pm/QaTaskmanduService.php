<?php

namespace App\Services\Pm;

use App\Models\PmQaCheck;
use App\Models\PmQaTaskReview;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * Live Taskmandu data for a QA task item: the task's subtasks (the QA checklist), their comments,
 * and writes back to Taskmandu through its API. Task reads are never cached; each call reads the project.
 * The project list used by the pickers is cached for a few minutes.
 */
class QaTaskmanduService
{
    public function __construct(private TaskmanduClient $client) {}

    /**
     * Read the task from Taskmandu and line the checklist up with its subtasks.
     *
     * @return array{task:array<string,mixed>,subtasks:array<int,array<string,mixed>>}
     */
    public function live(PmQaTaskReview $review): array
    {
        $task = $this->fetchTask($review);
        $subtasks = collect($task['subTasks'] ?? [])->map(fn ($s) => $this->shapeSubtask($s))->values();
        $this->reconcile($review, $subtasks->all());

        return [
            'task' => [
                'title' => (string) ($task['title'] ?? $review->task_title),
                'description' => $task['description'] ?? null,
                'status' => $task['status'] ?? null,
                'comments' => $this->shapeComments($task['comments'] ?? []),
            ],
            'subtasks' => $subtasks->all(),
        ];
    }

    public function addSubtask(PmQaTaskReview $review, string $title, string $by): void
    {
        $title = $this->title($title);
        $this->call(fn () => $this->client->post($this->base($review).'/subtasks', ['title' => $title, 'assignedByName' => $by, 'status' => 'Assigned']));
        $this->live($review); // creates the matching check
        $this->refreshMirror($review);
    }

    public function renameSubtask(PmQaTaskReview $review, string $subtaskId, string $title): void
    {
        $title = $this->title($title);
        $this->call(fn () => $this->client->patch($this->base($review).'/subtasks/'.$subtaskId, ['title' => $title]));
        PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->where('subtask_id', $subtaskId)->update(['label' => mb_substr($title, 0, 300)]);
        $this->refreshMirror($review);
    }

    public function deleteSubtask(PmQaTaskReview $review, string $subtaskId): void
    {
        $this->call(fn () => $this->client->delete($this->base($review).'/subtasks/'.$subtaskId));
        PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->where('subtask_id', $subtaskId)->delete();
        $this->refreshMirror($review);
    }

    /** Comment on the task, or on one of its subtasks when $subtaskId is given. */
    public function addComment(PmQaTaskReview $review, ?string $subtaskId, string $text): void
    {
        $text = trim($text);
        if (trim(\App\Support\PmMedia::withoutImages($text)) === '' && \App\Support\PmMedia::in($text) === []) {
            throw ValidationException::withMessages(['text' => 'Write a comment first.']);
        }
        if (blank($review->project_id) && $subtaskId) {
            throw ValidationException::withMessages(['task' => 'This Taskmandu task has no subtasks to comment on.']);
        }
        $path = blank($review->project_id)
            ? '/tasks/'.$review->task_id.'/comments'
            : $this->base($review).($subtaskId ? '/subtasks/'.$subtaskId : '').'/comments';
        $this->call(fn () => $this->sendComment($path, $text));
        $this->refreshMirror($review);
    }

    public function renameTask(PmQaTaskReview $review, string $title): void
    {
        $title = $this->title($title);
        $path = blank($review->project_id) && filled($review->task_id) ? '/tasks/'.$review->task_id : $this->base($review);
        $this->call(fn () => $this->client->patch($path, ['title' => $title]));
        $review->forceFill(['task_title' => $title, 'qa_title' => null])->saveQuietly();
        $this->refreshMirror($review);
    }

    /**
     * QA's verdict on a task. Taskmandu only lets a task change through its own review steps, so: try the plain
     * status change, and follow what Taskmandu answers. A pending review is decided (approve, or return it with
     * the failure note). A task that was never submitted is submitted and then approved.
     *
     * Some tasks cannot be changed in Taskmandu at all (completed tasks can't be reopened, and reviews left
     * pending on a Completed task are refused). For those the QA result is still recorded here, a comment is
     * left on the Taskmandu task, and the returned warning says why Taskmandu was not updated.
     *
     * Any other refusal throws, and nothing is changed here.
     */
    public function applyVerdict(PmQaTaskReview $review, bool $passed, string $feedback = ''): ?string
    {
        $warning = $this->decideVerdict($review, $passed, $feedback);
        // Taskmandu tasks only show comments, so a fail note must be posted there; the review feedback alone is
        // not visible on the task. (When the verdict was recorded outside Taskmandu the comment is already posted.)
        if ($warning === null && ! $passed && trim($feedback) !== '') {
            try {
                $this->postQaComment($review, mb_substr("QA failed. {$feedback}", 0, 2000));
            } catch (RuntimeException $e) {
                report($e);

                return 'The task was sent back, but the fail note could not be posted as a comment. Tell the developer directly.';
            }
        }

        // Taskmandu took the verdict: update the local mirror now, so every screen (Plan manager, Today, QA triggers)
        // agrees straight away instead of showing Completed + pending review ("In Review") until the next five-minute sync.
        if ($warning === null) {
            \App\Models\PmCard::query()->where('task_id', $review->task_id)
                ->when(filled($review->project_id), fn ($q) => $q->where('project_id', $review->project_id))
                ->get()->each(fn ($card) => $card->forceFill($passed
                    ? ['status' => 'Completed', 'review_status' => 'APPROVED']
                    : ['status' => (string) config('pm.qa.fail_status', 'Assigned'), 'review_status' => 'CHANGES_REQUESTED'])->save());
        }

        // A pass leaves "QA passed: ..." on the Taskmandu task too, so the task itself shows what was verified.
        // (When the verdict was recorded outside Taskmandu the comment is already posted.)
        if ($warning === null && $passed) {
            try {
                $this->postPassRemark($review, $feedback);
            } catch (\Throwable $e) {
                report($e);

                return 'QA passed and the task is Completed, but the "QA passed" remark could not be posted as a comment. Tell the developer directly.';
            }
        }

        return $warning;
    }

    /**
     * The remark left on a task when QA passes it: what was checked, plus the tester's remarks and note.
     * Reads "QA passed: ..." so it is easy to find in the task's comments.
     */
    public function passRemark(PmQaTaskReview $review, string $note = ''): string
    {
        $checks = \App\Models\PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)
            ->where('is_done', true)->orderBy('sort')->orderBy('id')->pluck('label')
            ->map(fn ($l) => trim((string) $l))->filter()->values();

        $lines = [$checks->isEmpty() ? 'QA passed.' : 'QA passed: '.$checks->count().' '.str('check')->plural($checks->count()).' verified.'];
        foreach ($checks as $label) {
            $lines[] = '- '.$label;
        }
        foreach ([['Remarks', $review->qa_remarks], ['Note', $note]] as [$title, $text]) {
            $text = trim((string) $text);
            if ($text !== '' && ! in_array($text, ['QA passed in the QA Center.'], true)) {
                $lines[] = $title.': '.$text;
            }
        }

        return mb_substr(implode("\n", $lines), 0, 2000);
    }

    /**
     * Post the pass remark on the task's comments. Returns false when it was already there: the same text, or with
     * $onlyOnce any earlier "QA passed" comment (used when back-filling tasks that were passed before remarks existed).
     */
    public function postPassRemark(PmQaTaskReview $review, string $note = '', bool $onlyOnce = false): bool
    {
        return $this->postQaComment($review, $this->passRemark($review, $note), $onlyOnce);
    }

    /**
     * The one place QA results are written to a task's comments. Never repeats itself: if the task already has a
     * comment with exactly this text (or, with $anyEarlierPass, any "QA passed" comment) nothing is posted.
     * Returns true when a comment was posted.
     */
    private function postQaComment(PmQaTaskReview $review, string $text, bool $anyEarlierPass = false): bool
    {
        try {
            $comments = $this->shapeComments($this->fetchTask($review)['comments'] ?? []);
        } catch (\Throwable $e) {
            $comments = [];
        }
        $exists = collect($comments)->contains(fn (array $c) => $anyEarlierPass
            ? str_starts_with(strtolower(trim((string) $c['text'])), 'qa passed')
            : in_array(trim((string) $c['text']), $this->postedForms($text), true));
        if ($exists) {
            return false;
        }
        $this->sendComment($this->commentPath($review), $text);

        return true;
    }

    /**
     * Post a comment. Taskmandu comments are plain text, and a screenshot only previews when it is uploaded with
     * the comment, so pasted Markdown images (![name](url)) are downloaded from our R2 bucket and sent as the
     * comment's files; any other media link is left as a plain URL. If a screenshot cannot be fetched the
     * comment is still posted, with its link as plain text.
     */
    private function sendComment(string $path, string $text): void
    {
        $files = $this->commentImageFiles($text);
        $body = $files === [] ? \App\Support\PmMedia::plainUrls($text) : \App\Support\PmMedia::plainUrls(\App\Support\PmMedia::withoutImages($text));
        $body = mb_substr($body !== '' ? $body : 'Screenshot attached.', 0, 2000);
        if ($files === []) {
            $this->client->post($path, ['text' => $body]);

            return;
        }
        $this->client->postWithFiles($path, ['text' => $body], $files);
    }

    /**
     * Up to 5 images from the text that sit in our own R2 bucket, downloaded (5 MB each, image types only).
     * Returns [] if any of them cannot be fetched, so the caller falls back to plain links for all of them.
     *
     * @return list<array{name:string,contents:string}>
     */
    private function commentImageFiles(string $text): array
    {
        $base = rtrim((string) config('services.r2.public_url'), '/');
        $images = array_values(array_filter(
            \App\Support\PmMedia::in($text),
            fn (array $a) => $base !== '' && str_starts_with($a['url'], $base.'/') && preg_match('/\.(png|jpe?g|gif|webp)(\?|$)/i', $a['url']) === 1,
        ));
        $files = [];
        foreach (array_slice($images, 0, 5) as $img) {
            try {
                $res = \Illuminate\Support\Facades\Http::timeout(15)->get($img['url']);
            } catch (\Throwable $e) {
                return [];
            }
            if ($res->failed() || strlen($res->body()) > 5 * 1024 * 1024 || ! str_starts_with((string) $res->header('Content-Type'), 'image/')) {
                return [];
            }
            $files[] = ['name' => basename(parse_url($img['url'], PHP_URL_PATH) ?: 'screenshot.png'), 'contents' => $res->body()];
        }

        return $files;
    }

    private function commentPath(PmQaTaskReview $review): string
    {
        return blank($review->project_id) ? '/tasks/'.$review->task_id.'/comments' : $this->base($review).'/comments';
    }

    private function decideVerdict(PmQaTaskReview $review, bool $passed, string $feedback = ''): ?string
    {
        $returnTo = (string) config('pm.qa.fail_status', 'Assigned');
        try {
            $task = $this->setStatus($review, $passed ? (string) config('pm.qa.pass_status', 'Completed') : $returnTo);
            // Completed -> Completed is accepted but leaves a pending review open, so it still needs deciding.
            if (! $passed || strtoupper((string) ($task['reviewStatus'] ?? '')) !== 'PENDING' || blank($review->project_id)) {
                return null;
            }
        } catch (ValidationException $e) {
            if (blank($review->project_id)) {
                throw $e;
            }
            if ($this->refusedBecause($e, 'cannot be reopened')) {
                return $this->recordOutsideTaskmandu($review, $passed, $feedback, 'completed tasks cannot be reopened there');
            }
            if ($passed && $this->refusedBecause($e, 'passes qa')) {
                $this->review($review, 'post', '/submit-review', []);
            } elseif (! $this->refusedBecause($e, 'review is pending')) {
                throw $e;
            }
        }

        $body = $passed
            ? ['decision' => 'APPROVED', 'feedback' => $feedback !== '' ? $feedback : 'QA passed in the QA Center.']
            : ['decision' => 'CHANGES_REQUESTED', 'feedback' => mb_substr($feedback, 0, 2000), 'nextStatus' => $returnTo];
        try {
            $this->review($review, 'patch', '/review', $body);
        } catch (ValidationException $e) {
            if (! $this->refusedBecause($e, 'out of sync')) {
                throw $e;
            }

            return $this->recordOutsideTaskmandu($review, $passed, $feedback, 'its pending review is stuck');
        }

        return null;
    }

    /**
     * QA wants a task tested again: put it back into review in Taskmandu (Awaiting Review, review PENDING) through
     * its submit-review call, the same as a developer submitting it. Returns a warning when Taskmandu refuses
     * (a Completed task cannot be reopened there), and the item is still re-queued here.
     */
    public function requeue(PmQaTaskReview $review): ?string
    {
        try {
            if (blank($review->project_id)) {
                $this->setStatus($review, 'In Review');
            } else {
                $this->review($review, 'post', '/submit-review', []);
            }
            $this->refreshMirror($review);
        } catch (ValidationException $e) {
            if ($this->refusedBecause($e, 'already awaiting review')) {
                return null;
            }

            return 'Re-queued in QA only. Taskmandu would not put this task back in review: '.collect($e->errors())->flatten()->first();
        }

        return null;
    }

    /**
     * Set the Taskmandu task's status and return the saved task (empty when the response doesn't carry it).
     * Throws a ValidationException that says nothing was changed when Taskmandu refuses, so the caller
     * can stop before touching its own records.
     *
     * @return array<string,mixed>
     */
    public function setStatus(PmQaTaskReview $review, string $status): array
    {
        if (blank($review->task_id)) {
            throw ValidationException::withMessages(['task' => 'This QA item is not linked to a Taskmandu task, so its status can\'t be changed there.']);
        }
        try {
            $res = blank($review->project_id)
                ? $this->client->patch('/tasks/'.$review->task_id.'/status', ['status' => $status])
                : $this->client->patch($this->base($review), ['status' => $status]);
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages(['taskmandu' => "Taskmandu did not accept the change to {$status}, so nothing was changed here either. ".$e->getMessage()]);
        }

        // A project task update answers with the whole project, so look the task up in it.
        $task = blank($review->project_id)
            ? data_get($res, 'data', $res)
            : $this->findTask((array) data_get($res, 'data.tasks', []), (string) $review->task_id);
        $task = is_array($task) ? $task : [];

        // Taskmandu can answer 200 and still leave the status as it was. Check it, so a silent no-op shows
        // an error instead of QA saying Completed while Taskmandu says something else.
        $saved = $task['status'] ?? null;
        if (is_string($saved) && strcasecmp(trim($saved), $status) !== 0) {
            \Illuminate\Support\Facades\Log::warning('Taskmandu ignored status change', [
                'task_id' => $review->task_id, 'project_id' => $review->project_id,
                'wanted' => $status, 'got' => $saved, 'reviewStatus' => $task['reviewStatus'] ?? null,
            ]);
            throw ValidationException::withMessages(['taskmandu' => "Taskmandu answered OK but kept the task as {$saved} instead of {$status}, so nothing was changed here either."]);
        }

        return $task;
    }

    private function review(PmQaTaskReview $review, string $method, string $suffix, array $body): void
    {
        try {
            $this->client->{$method}($this->base($review).$suffix, $body);
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages(['taskmandu' => 'Taskmandu did not accept the review decision, so nothing was changed here either. '.$e->getMessage()]);
        }
    }

    private function refusedBecause(ValidationException $e, string $needle): bool
    {
        return str_contains(strtolower(implode(' ', $e->errors()['taskmandu'] ?? [])), $needle);
    }

    /** Leave the QA result on the Taskmandu task as a comment, and describe what was not updated. */
    private function recordOutsideTaskmandu(PmQaTaskReview $review, bool $passed, string $feedback, string $why): string
    {
        $result = $passed ? 'QA passed' : 'QA failed';
        $warning = "{$result} is saved here, but Taskmandu was not updated: {$why}.";
        $body = $passed ? $this->passRemark($review, $feedback) : trim("{$result}. {$feedback}");
        $text = mb_substr($body."\n(Task status was not updated: {$why}.)", 0, 2000);
        try {
            // Sending verdicts again must not stack the same comment on the task.
            if (! $this->hasComment($review, $text)) {
                $this->sendComment($this->base($review).'/comments', $text);
            }
        } catch (RuntimeException $e) {
            report($e);

            return $warning.' The comment could not be posted either, so tell the developer directly.';
        }

        return $warning.' The result was added to the task as a comment.';
    }

    private function hasComment(PmQaTaskReview $review, string $text): bool
    {
        try {
            $comments = $this->shapeComments($this->fetchTask($review)['comments'] ?? []);
        } catch (\Throwable $e) {
            return false;
        }

        return collect($comments)->contains(fn (array $c) => in_array($c['text'], $this->postedForms($text), true));
    }

    /** The ways $text can end up in a Taskmandu comment (screenshots uploaded, or left as plain links). */
    private function postedForms(string $text): array
    {
        $noImages = \App\Support\PmMedia::plainUrls(\App\Support\PmMedia::withoutImages($text));

        return array_values(array_unique([trim($text), \App\Support\PmMedia::plainUrls($text), $noImages !== '' ? $noImages : 'Screenshot attached.']));
    }

    /**
     * Every Taskmandu project as [{id, name}], A to Z. Cached briefly because the QA tab reloads often.
     * Returns null when Taskmandu can't be reached; callers fall back to the projects already synced.
     *
     * @return array<int,array{id:string,name:string}>|null
     */
    public function projects(bool $fresh = false): ?array
    {
        if (! $this->client->configured()) {
            return null;
        }
        if ($fresh) {
            Cache::forget('pm.qa.taskmandu_projects');
        }
        $cached = Cache::get('pm.qa.taskmandu_projects');
        if (is_array($cached)) {
            return $cached['ok'] ? $cached['rows'] : null;
        }

        try {
            $rows = collect($this->client->paginate('/projects'))
                ->filter(fn ($p) => is_array($p) && filled($p['_id'] ?? null) && filled(trim((string) ($p['name'] ?? ''))))
                ->map(fn ($p) => ['id' => (string) $p['_id'], 'name' => trim((string) $p['name'])])
                ->unique('id')->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all();
            Cache::put('pm.qa.taskmandu_projects', ['ok' => true, 'rows' => $rows], 300);

            return $rows;
        } catch (\Throwable $e) {
            report($e);
            Cache::put('pm.qa.taskmandu_projects', ['ok' => false, 'rows' => []], 60);

            return null;
        }
    }

    /** Create a project in Taskmandu and return it as {id, name}. */
    public function createProject(string $name): array
    {
        $name = mb_substr(trim($name), 0, 200);
        if ($name === '') {
            throw ValidationException::withMessages(['name' => 'Enter a project name.']);
        }
        $res = $this->call(fn () => $this->client->post('/projects', ['name' => $name, 'status' => 'Planning']));
        $id = (string) ($res['data']['_id'] ?? '');
        if ($id === '') {
            throw ValidationException::withMessages(['taskmandu' => 'Taskmandu created the project but did not return its id. Refresh and look for it in the list.']);
        }
        Cache::forget('pm.qa.taskmandu_projects');

        return ['id' => $id, 'name' => (string) ($res['data']['name'] ?? $name)];
    }

    // ------------------------------------------------------------------ internals

    /** Update the local copy that Today, All tasks, Plan manager and reports read from. */
    private function refreshMirror(PmQaTaskReview $review): void
    {
        if (blank($review->task_id)) {
            return;
        }
        $sync = app(TaskmanduSync::class);
        blank($review->project_id) ? $sync->refreshStandaloneTask((string) $review->task_id) : $sync->refreshProject((string) $review->project_id);
    }

    private function base(PmQaTaskReview $review): string
    {
        if (blank($review->project_id) || blank($review->task_id)) {
            throw ValidationException::withMessages(['task' => 'This Taskmandu task is not in a project, so it has no subtasks. Its checks live only in the QA Center.']);
        }

        return '/projects/'.$review->project_id.'/tasks/'.$review->task_id;
    }

    private function fetchTask(PmQaTaskReview $review): array
    {
        if (blank($review->task_id)) {
            throw ValidationException::withMessages(['task' => 'This QA item is not linked to a Taskmandu task.']);
        }

        // A standalone task (not in a project) is read on its own.
        if (blank($review->project_id)) {
            $task = $this->call(fn () => $this->client->get('/tasks/'.$review->task_id))['data'] ?? null;
            if (is_array($task) && $task !== []) {
                return $task;
            }
            throw ValidationException::withMessages(['task' => 'Taskmandu no longer has this task.']);
        }

        $project = $this->call(fn () => $this->client->get('/projects/'.$review->project_id))['data'] ?? [];
        $found = $this->findTask($project['tasks'] ?? [], $review->task_id);

        // Taskmandu's single-project GET sometimes comes back without its tasks while the project list still
        // has them (the Project tab works around the same thing). Look in the list before giving up.
        if ($found === null) {
            foreach ($this->call(fn () => $this->client->paginate('/projects')) as $listed) {
                if (($listed['_id'] ?? null) === $review->project_id) {
                    $found = $this->findTask($listed['tasks'] ?? [], $review->task_id);
                    break;
                }
            }
        }

        return $found ?? throw ValidationException::withMessages(['task' => 'Taskmandu no longer has this task.']);
    }

    /** @param array<int,mixed> $tasks */
    private function findTask(array $tasks, string $taskId): ?array
    {
        foreach ($tasks as $task) {
            if (is_array($task) && ($task['_id'] ?? null) === $taskId) {
                return $task;
            }
        }

        return null;
    }

    private function call(callable $fn): array
    {
        try {
            return $fn() ?? [];
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages(['taskmandu' => $e->getMessage()]);
        }
    }

    private function title(string $title): string
    {
        $title = trim($title);
        if ($title === '') {
            throw ValidationException::withMessages(['title' => 'Enter some text.']);
        }

        return mb_substr($title, 0, 200);
    }

    private function shapeSubtask(array $s): array
    {
        return [
            'id' => (string) ($s['_id'] ?? ''),
            'title' => (string) ($s['title'] ?? ''),
            'status' => $s['status'] ?? null,
            'comments' => $this->shapeComments($s['comments'] ?? []),
        ];
    }

    /** Image urls of a comment's attachments. Taskmandu serves its uploads from /uploads on its own host. */
    private function commentImages(mixed $attachments): array
    {
        $p = parse_url((string) config('services.taskmandu.base_url'));
        $origin = isset($p['scheme'], $p['host']) ? $p['scheme'].'://'.$p['host'].(isset($p['port']) ? ':'.$p['port'] : '') : '';

        return collect(is_array($attachments) ? $attachments : [])
            ->map(function ($a) use ($origin) {
                $url = is_array($a) ? trim((string) ($a['url'] ?? '')) : '';
                if ($url === '') {
                    return null;
                }
                if (! preg_match('~^https?://~i', $url)) {
                    $url = $origin.'/uploads/'.preg_replace('~^/?(uploads/)?~', '', $url);
                }

                return ['url' => $url, 'name' => (string) ($a['name'] ?? 'image')];
            })->filter()->values()->all();
    }

    private function shapeComments(array $comments): array
    {
        return collect($comments)->filter(fn ($c) => is_array($c))->map(fn ($c) => [
            'id' => (string) ($c['_id'] ?? $c['id'] ?? ''),
            'text' => trim((string) ($c['text'] ?? $c['content'] ?? $c['message'] ?? '')),
            'author' => trim((string) ($c['authorName'] ?? $c['createdByName'] ?? $c['userName'] ?? '')) ?: null,
            'at' => $c['createdAt'] ?? $c['created_at'] ?? null,
            'images' => $this->commentImages($c['attachments'] ?? []),
        ])->filter(fn ($c) => $c['text'] !== '')->values()->all();
    }

    /** One check per Taskmandu subtask: link existing checks by title, add the missing ones, refresh titles. */
    private function reconcile(PmQaTaskReview $review, array $subtasks): void
    {
        $checks = PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->get();
        $sort = (int) ($checks->max('sort') ?? -1);

        foreach ($subtasks as $s) {
            if ($s['id'] === '' || $s['title'] === '') {
                continue;
            }
            $linked = $checks->firstWhere('subtask_id', $s['id']);
            $byTitle = $checks->first(fn ($c) => blank($c->subtask_id) && mb_strtolower(trim($c->label)) === mb_strtolower(trim($s['title'])));
            if ($linked) {
                if ($linked->label !== mb_substr($s['title'], 0, 300)) {
                    $linked->update(['label' => mb_substr($s['title'], 0, 300)]);
                }
            } elseif ($byTitle) {
                $byTitle->update(['subtask_id' => $s['id']]);
            } elseif ($checks->count() < QaCenterService::MAX_CHECKS) {
                $checks->push(PmQaCheck::create(['item_type' => 'task', 'item_id' => $review->id, 'label' => mb_substr($s['title'], 0, 300), 'sort' => ++$sort, 'subtask_id' => $s['id']]));
            }
        }

        // A linked check whose subtask is gone from Taskmandu was deleted there; drop it here too.
        $ids = collect($subtasks)->pluck('id')->all();
        PmQaCheck::query()->where('item_type', 'task')->where('item_id', $review->id)->whereNotNull('subtask_id')->whereNotIn('subtask_id', $ids)->delete();
    }
}
