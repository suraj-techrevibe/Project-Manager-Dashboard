<?php

namespace App\Services\Pm;

use App\Models\PmActivity;
use App\Models\PmCard;
use App\Models\PmSubtask;
use App\Models\PmTaskmanduEvent;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class TaskmanduSync
{
    private bool $baseline = false;
    /** Remote identifiers observed in the last fully successful pull. */
    private array $seenExternalIds = [];
    public function __construct(private TaskmanduClient $client, private TaskQaInboxService $taskQaInbox) {}
    public function configured(): bool { return $this->client->configured(); }
    /** Return every Taskmandu project, across all Taskmandu API pages. */
    /** Create a project in Taskmandu (the PM login is allowed to) and return its id. */
    public function createProject(string $name, string $description = ''): string { $r = $this->client->post('/projects', ['name' => $name, 'description' => $description, 'status' => 'Active']); $id = $r['data']['_id'] ?? null; if (! $id) { throw new RuntimeException('Taskmandu did not return the new project.'); } return (string) $id; }
    public function listProjects(): array { return $this->client->paginate('/projects'); }
    public function run(): int { try { $employees=$this->employeeMap(); $count=0; $this->baseline=PmCard::query()->exists(); $this->seenExternalIds=[]; Cache::forget('pm.last_sync_warning'); $count+=$this->syncStandaloneTasks($employees); $count+=$this->syncProjectBoards($employees); $this->reconcileMissingRemoteCards(); Cache::forever('pm.last_synced_at',now()->toIso8601String()); Cache::forget('pm.last_sync_error'); return $count; } catch (\Throwable $e) { Cache::forever('pm.last_sync_error',['message'=>$e->getMessage(),'at'=>now()->toIso8601String()]); throw new RuntimeException('Taskmandu sync failed: '.$e->getMessage(), 0, $e); } }
    public function employeeMap(): array { $map=[]; foreach($this->client->paginate('/employees') as $e){$name=trim(($e['firstName']??'').' '.($e['lastName']??''));foreach(['employeeId','_id','userId'] as $key)if(!empty($e[$key])&&is_string($e[$key]))$map[$e[$key]]=$name;} return $map; }
    private ?array $employeeRows = null;

public function mongoIdFor(string $idOrCode): string
{
    $this->employeeRows ??= collect($this->client->paginate('/employees'))->all();

    foreach ($this->employeeRows as $e) {
        if (!empty($e['_id']) && in_array($idOrCode, [$e['employeeId'] ?? null, $e['_id']], true)) {
            return (string) $e['_id'];
        }
    }

    return $idOrCode;
}
    /**
     * Bring the local copy of one project (its tasks and subtasks) up to date right after the app writes to
     * Taskmandu, so other screens don't wait for the next full sync. Best effort: a failure is only logged.
     * Tasks are never removed here (the full sync does that); subtasks are removed only for tasks that came
     * back with their subtask list.
     */
    public function refreshProject(string $projectId): void
    {
        try {
            $detail = $this->client->get("/projects/{$projectId}")['data'] ?? [];
            if (empty($detail['tasks'])) {
                $detail = collect($this->client->paginate('/projects'))->firstWhere('_id', $projectId) ?? $detail;
            }
            if (empty($detail['tasks'])) {
                return;
            }
            $this->baseline = PmCard::query()->exists();
            $seenSubs = [];
            $this->syncProject(['_id' => $projectId] + $detail, $detail, $this->employeeMap(), $seenSubs);
            $taskIds = collect($detail['tasks'])->filter(fn ($t) => is_array($t['subTasks'] ?? null))->pluck('_id')->all();
            PmSubtask::query()->where('project_id', $projectId)->whereIn('task_id', $taskIds)
                ->whereNotIn('external_id', $seenSubs ?: [''])->delete();
        } catch (\Throwable $e) {
            Log::warning('[pm:sync] Could not refresh project after a change: '.$e->getMessage(), ['project_id' => $projectId]);
        }
    }

    /** Same, for a task that is not in a project. */
    public function refreshStandaloneTask(string $taskId): void
    {
        try {
            $task = $this->client->get("/tasks/{$taskId}")['data'] ?? [];
            if (empty($task['_id'])) {
                return;
            }
            $this->baseline = PmCard::query()->exists();
            $this->syncStandaloneTask($task, $this->employeeMap());
        } catch (\Throwable $e) {
            Log::warning('[pm:sync] Could not refresh task after a change: '.$e->getMessage(), ['task_id' => $taskId]);
        }
    }

    private function names(array $employees,array $ids):?string{$names=collect($ids)->map(fn($id)=>$employees[$id]??$id)->filter();return $names->isEmpty()?null:$names->implode(', ');}
    private function syncStandaloneTasks(array $employees):int{$tasks=$this->client->paginate('/tasks');foreach($tasks as $t){$this->syncStandaloneTask($t,$employees);}return count($tasks);}
    private function syncStandaloneTask(array $t,array $employees):void{$frontend=rtrim(config('services.taskmandu.frontend_url',''),'/');$externalId='task:'.$t['_id'];$this->seenExternalIds[]=$externalId;$card=PmCard::firstOrNew(['external_id'=>$externalId]);[$existed,$oldStatus,$oldComments]=[$card->exists,$card->status,(int)$card->comments_count];$card->fill(['title'=>$t['title'],'description'=>$t['description']??null,'assignee'=>$this->names($employees,$t['assignedToId']??[]),'status'=>$t['status'],'review_status'=>$t['reviewStatus']??'NONE','due_at'=>$t['dueDate']??null,'last_activity_at'=>Carbon::parse($t['updatedAt']),'subtasks_count'=>0,'subtasks_completed_count'=>0,'project_id'=>null,'project_name'=>null,'task_id'=>$t['_id'],'priority'=>$t['priority']??null,'estimated_hours'=>$t['estimatedHours']??null,'tags'=>$t['tags']??[],'comments_count'=>count($t['comments']??[]),'assigned_by'=>$t['assignedByName']??null,'url'=>$frontend?"{$frontend}/tasks/{$t['_id']}":null]);$card->save();$this->track($card,$existed,$oldStatus,$oldComments);try{$this->taskQaInbox->observe($card);}catch(\Throwable $e){Log::warning('[pm:qa] Could not update task QA inbox: '.$e->getMessage(),['external_id'=>$externalId]);}}
    private function syncProjectBoards(array $employees):int{$projects=$this->client->paginate('/projects');$count=0;$seenSubs=[];foreach($projects as $summary){$detail=$this->client->get("/projects/{$summary['_id']}")['data']??[];
            $p=is_array($detail)&&$detail!==[]?$detail:$summary;
            // Match ProjectController::show(): Taskmandu's project-detail endpoint can
            // omit tasks even though the project-list response includes the task board.
            // The Project tab already falls back to that list response; QA sync must do
            // the same or completed project tasks never reach the local QA mirror.
            if(empty($p['tasks']) && !empty($summary['tasks']) && is_array($summary['tasks'])){
                $p['tasks']=$summary['tasks'];
            }
            $p['_id']=$p['_id']??$summary['_id'];
            $p['name']=$p['name']??$summary['name']??null;
            $count+=$this->syncProject($p,$p,$employees,$seenSubs);}$this->reconcileMissingSubtasks($seenSubs);return $count;}
    /** Mirror every task (and subtask) of one project. */
    private function syncProject(array $p,array $detail,array $employees,array &$seenSubs):int{$frontend=rtrim(config('services.taskmandu.frontend_url',''),'/');$count=0;$p['name']=$p['name']??$detail['name']??null;foreach($p['tasks']??[] as $t){$lastComment=collect($t['comments']??[])->last();$lastActivity=collect([$lastComment['createdAt']??null,$t['updatedAt']??null,$t['createdAt']??null])->merge(collect($t['subTasks']??[])->pluck('completedAt'))->filter()->map(fn($at)=>Carbon::parse($at))->max();$externalId="project:{$p['_id']}:task:{$t['_id']}";$this->seenExternalIds[]=$externalId;$card=PmCard::firstOrNew(['external_id'=>$externalId]);[$existed,$oldStatus,$oldComments]=[$card->exists,$card->status,(int)$card->comments_count];$card->fill(['title'=>$t['title'],'description'=>$t['description']??null,'assignee'=>$this->names($employees,$t['assignedToId']??[]),'status'=>$t['status'],'review_status'=>$t['reviewStatus']??'NONE','due_at'=>$t['dueDate']??null,'last_activity_at'=>$lastActivity,'subtasks_count'=>count($t['subTasks']??[]),'subtasks_completed_count'=>$this->completedSubtaskCount($t['subTasks']??[]),'project_id'=>$p['_id'],'project_name'=>$p['name'],'task_id'=>$t['_id'],'priority'=>$t['priority']??null,'estimated_hours'=>$t['estimatedHours']??null,'tags'=>$t['tags']??[],'comments_count'=>count($t['comments']??[]),'assigned_by'=>$t['assignedByName']??null,'url'=>$frontend?"{$frontend}/projects/{$p['_id']}":null]);$card->save();$this->track($card,$existed,$oldStatus,$oldComments);try{$this->taskQaInbox->observe($card);}catch(\Throwable $e){Log::warning('[pm:qa] Could not update task QA inbox: '.$e->getMessage(),['external_id'=>$externalId]);}$this->captureStatusEvent($p,$t,$card,$existed,$oldStatus,$t['status']??null,$t['updatedAt']??null);$this->captureComments($p,$t,$card,null,$t['comments']??[]);$count++;$this->syncSubTasks($p,$t,$card,$employees,$seenSubs);}return $count;}
    /**
     * Largest share of the mirror one sync may remove. A bigger drop almost always means the
     * remote view shrank (service-account permissions, membership change, partial/empty
     * response) rather than that most of the work was really deleted in Taskmandu.
     */
    private const MAX_DELETE_FRACTION = 0.3;
    private const MIN_DELETE_GUARD = 10;

    /**
     * Reconcile only Taskmandu-owned mirror rows, and only after every remote
     * list/detail request completed successfully. PM-only cards are untouched.
     * Refuses (and records a warning) when the delete looks like a shrunken remote view.
     */
    private function reconcileMissingRemoteCards(): void
    {
        $mirror = fn () => PmCard::query()->where(function ($query) {
            $query->where('external_id', 'like', 'task:%')
                ->orWhere('external_id', 'like', 'project:%');
        });

        $total = (clone $mirror())->count();
        $stale = (clone $mirror())->whereNotIn('external_id', $this->seenExternalIds ?: ['__no_remote_tasks__']);
        $missing = (clone $stale)->count();

        if ($missing === 0) {
            return;
        }

        if ($this->deleteLooksUnsafe($total, $missing, count($this->seenExternalIds))) {
            $this->warnSkippedDelete('cards', $missing, $total);

            return;
        }

        DB::transaction(fn () => $stale->delete());
    }

    /** Same protection for the sub-task mirror. */
    private function reconcileMissingSubtasks(array $seenSubs): void
    {
        $total = PmSubtask::query()->count();
        $stale = PmSubtask::query()->whereNotIn('external_id', $seenSubs ?: ['']);
        $missing = (clone $stale)->count();

        if ($missing === 0) {
            return;
        }

        if ($this->deleteLooksUnsafe($total, $missing, count($seenSubs))) {
            $this->warnSkippedDelete('sub-tasks', $missing, $total);

            return;
        }

        DB::transaction(fn () => $stale->delete());
    }

    private function deleteLooksUnsafe(int $total, int $missing, int $seen): bool
    {
        if ($total === 0) {
            return false;
        }

        // Nothing seen at all but we hold local rows: an empty pull, never a real mass delete.
        if ($seen === 0) {
            return true;
        }

        return $missing >= self::MIN_DELETE_GUARD && ($missing / $total) > self::MAX_DELETE_FRACTION;
    }

    private function warnSkippedDelete(string $what, int $missing, int $total): void
    {
        $message = "Skipped removing {$missing} of {$total} mirrored {$what} that Taskmandu did not return. "
            .'That is too many to be real deletions — check the sync account\'s role (needs projects:manage) and project membership.';

        Log::warning('[pm:sync] '.$message);
        Cache::forever('pm.last_sync_warning', ['message' => $message, 'at' => now()->toIso8601String()]);
    }

    private function syncSubTasks(array $project,array $task,PmCard $parent,array $employees,array &$seen):void{
        $frontend=rtrim(config('services.taskmandu.frontend_url',''),'/');
        foreach($task['subTasks']??[] as $s){
            $key="project:{$project['_id']}:task:{$task['_id']}:sub:{$s['_id']}";
            $seen[]=$key;
            $local=PmSubtask::query()->where('external_id',$key)->first();
            $oldStatus=$local?->status;
            $status=(string)($s['status']??'Assigned');
            $completed=$status==='Completed';
            // Older Taskmandu sub-tasks may not have completedAt; updatedAt is the best
            // available timestamp once the status is Completed.
            $completedAt=$completed&&!empty($s['completedAt'])?Carbon::parse($s['completedAt']):($completed&&!empty($s['updatedAt'])?Carbon::parse($s['updatedAt']):null);
            PmSubtask::updateOrCreate(['external_id'=>$key],[
                'project_id'=>$project['_id'],'project_name'=>$project['name'],'task_id'=>$task['_id'],'subtask_id'=>$s['_id'],
                'parent_title'=>$task['title'],'parent_assignee'=>$parent->assignee,'parent_due_at'=>$task['dueDate']??null,
                'title'=>$s['title'],'assignee'=>$this->names($employees,$s['assignedToId']??[]),'assigned_by'=>$s['assignedByName']??null,
                'status'=>$status,'completed_at'=>$completedAt,'comments_count'=>count($s['comments']??[]),
                'remote_created_at'=>!empty($s['createdAt'])?Carbon::parse($s['createdAt']):null,
                'url'=>$frontend?"{$frontend}/projects/{$project['_id']}":null,
            ]);
            if($this->baseline && $oldStatus!==null && $oldStatus!==$status){
                PmActivity::record('subtask_status_change',$parent,[
                    'from'=>$oldStatus,'to'=>$status,'subtask_id'=>(string)$s['_id'],'subtask_title'=>(string)($s['title']??''),
                ]);
                $this->recordTaskmanduEvent([
                    'event_key'=>'substatus:'.$project['_id'].':'.$task['_id'].':'.$s['_id'].':'.$oldStatus.':'.$status.':'.($s['updatedAt']??now()->toIso8601String()),
                    'event_type'=>'subtask_status','project_id'=>(string)$project['_id'],'project_name'=>(string)($project['name']??''),
                    'task_id'=>(string)$task['_id'],'task_title'=>(string)($task['title']??''),'subtask_id'=>(string)$s['_id'],
                    'subtask_title'=>(string)($s['title']??''),'owner_name'=>$parent->assignee,'actor_name'=>null,
                    'body'=>null,'status_from'=>$oldStatus,'status_to'=>$status,'occurred_at'=>$s['updatedAt']??now()->toIso8601String(),
                ]);
            }
            $this->captureComments($project,$task,$parent,(string)($s['title']??''),$s['comments']??[],(string)$s['_id']);
        }
    }
    private function captureComments(array $project,array $task,PmCard $parent,?string $subtaskTitle,array $comments,?string $subtaskId=null):void
    {
        foreach($comments as $comment){
            if(!is_array($comment)) continue;
            $body=trim((string)($comment['text']??$comment['content']??$comment['message']??''));
            $createdAt=$comment['createdAt']??$comment['created_at']??null;
            if($body===''||!$createdAt) continue;
            $author=trim((string)($comment['authorName']??$comment['createdByName']??$comment['userName']??$comment['authorId']??''));
            $sourceId=(string)($comment['_id']??$comment['id']??'');
            $key=$sourceId!==''?'comment:'.$sourceId:'comment:'.sha1(json_encode([$project['_id']??'',$task['_id']??'',$subtaskId,$createdAt,$author,$body]));
            $this->recordTaskmanduEvent([
                'event_key'=>$key,'event_type'=>'comment','project_id'=>(string)($project['_id']??''),
                'project_name'=>(string)($project['name']??''),'task_id'=>(string)($task['_id']??''),
                'task_title'=>(string)($task['title']??''),'subtask_id'=>$subtaskId,'subtask_title'=>$subtaskTitle,
                'owner_name'=>$parent->assignee,'actor_name'=>$author?:null,'body'=>$body,
                'status_from'=>null,'status_to'=>null,'occurred_at'=>$createdAt,
            ]);
        }
    }

    private function captureStatusEvent(array $project,array $task,PmCard $card,bool $existed,?string $oldStatus,?string $newStatus,?string $updatedAt):void
    {
        if(!$this->baseline||!$existed||$oldStatus===null||$newStatus===null||$oldStatus===$newStatus) return;
        $this->recordTaskmanduEvent([
            'event_key'=>'taskstatus:'.($project['_id']??'').':'.($task['_id']??'').':'.$oldStatus.':'.$newStatus.':'.($updatedAt??now()->toIso8601String()),
            'event_type'=>'task_status','project_id'=>(string)($project['_id']??''),'project_name'=>(string)($project['name']??''),
            'task_id'=>(string)($task['_id']??''),'task_title'=>(string)($task['title']??''),'subtask_id'=>null,
            'subtask_title'=>null,'owner_name'=>$card->assignee,'actor_name'=>null,'body'=>null,
            'status_from'=>$oldStatus,'status_to'=>$newStatus,'occurred_at'=>$updatedAt??now()->toIso8601String(),
        ]);
    }

    private function recordTaskmanduEvent(array $event):void
    {
        try {
            PmTaskmanduEvent::firstOrCreate(['event_key'=>$event['event_key']],$event);
        } catch (\Throwable $e) {
            report($e);
        }
    }

    private function completedSubtaskCount(array $subtasks): int
    {
        return collect($subtasks)->filter(fn($s)=>(string)($s['status']??'')==='Completed')->count();
    }
    public function assignSubTask(PmSubtask $sub,string $employeeId):string{$this->client->patch("/projects/{$sub->project_id}/tasks/{$sub->task_id}/subtasks/{$sub->subtask_id}",['assignedToId'=>[$employeeId]]);$name=collect($this->listEmployees())->firstWhere('employeeId',$employeeId)['name']??null;return $name?:$employeeId;}
    public function createSubTask(string $projectId,string $taskId,string $title,string $assigneeEmployeeId,string $assignedByName):array{return $this->client->post("/projects/{$projectId}/tasks/{$taskId}/subtasks",['title'=>$title,'assignedToId'=>[$assigneeEmployeeId],'assignedByName'=>$assignedByName,'status'=>'Assigned']);}
    public function updateTask(string $taskId,string $title,string $description,string $assigneeEmployeeId,string $dueDate,array $extra=[]):array{$extra=\App\Support\PmMedia::into($extra,$description);return $this->client->patch("/tasks/{$taskId}",array_merge(['title'=>$title,'description'=>$description,'assignedToId'=>[$assigneeEmployeeId],'dueDate'=>$dueDate],array_filter($extra,fn($v)=>$v!==null&&$v!==[]&&$v!=='')));}
    public function updateProjectTask(string $projectId,string $taskId,string $title,string $description,string|array $assigneeEmployeeId,string $assignedByName,string $dueDate,array $extra=[]):array{$extra=\App\Support\PmMedia::into($extra,$description);return $this->client->patch("/projects/{$projectId}/tasks/{$taskId}",array_merge(['title'=>$title,'description'=>$description,'assignedToId'=>(array)$assigneeEmployeeId,'assignedByName'=>$assignedByName,'dueDate'=>$dueDate],array_filter($extra,fn($v)=>$v!==null&&$v!==[]&&$v!=='')));}
    public function getProjectTask(string $projectId,string $taskId):array{$project=$this->client->get("/projects/{$projectId}")['data']??[];foreach($project['tasks']??[] as $task){if(($task['_id']??null)===$taskId)return $task;}throw new RuntimeException('Taskmandu project task was not found.');}
    public function updateProjectSubTask(string $projectId,string $taskId,string $subTaskId,string $title,string $assigneeEmployeeId):array{return $this->client->patch("/projects/{$projectId}/tasks/{$taskId}/subtasks/{$subTaskId}",['title'=>$title,'assignedToId'=>[$assigneeEmployeeId]]);}
    public function deleteProjectSubTask(string $projectId,string $taskId,string $subTaskId):array{return $this->client->delete("/projects/{$projectId}/tasks/{$taskId}/subtasks/{$subTaskId}");}
    /**
     * Bring a task's subtasks in Taskmandu in line with what the caller holds.
     *
     * A subtask is matched by its Taskmandu id when the caller knows it, otherwise by title. A matched subtask is
     * renamed only when matched by id. Its assignee changes only when the caller asks (`follow_owner`) and it was
     * still on the task's previous owner, so a subtask someone reassigned in Taskmandu is left alone.
     * Only ids listed in $removed are ever deleted, and never a completed or commented one.
     *
     * $known must be the task as it was BEFORE the parent task was updated.
     */
    public function syncProjectTaskSubtasks(string $projectId,string $taskId,array $desired,string $assignedByName,?array $known=null,array $removed=[]):array
    {
        $task = $known ?? $this->getProjectTask($projectId, $taskId);
        $ids = fn ($list) => collect((array) $list)->map(fn ($a) => is_array($a) ? (string) ($a['_id'] ?? '') : (string) $a)->filter()->sort()->values()->all();
        $norm = fn ($title) => mb_strtolower(trim((string) $title));
        // Plan subtasks are sent as "Build: title"; one written in Taskmandu without the prefix is the same subtask.
        $same = fn ($theirs, $ours) => $norm($theirs) === $norm($ours) || 'build: '.$norm($theirs) === $norm($ours);
        $existing = collect($task['subTasks'] ?? [])->filter(fn ($s) => filled($s['_id'] ?? null))->keyBy(fn ($s) => (string) $s['_id']);
        $owners = $ids($task['assignedToId'] ?? []);

        // Id matches are claimed first, so a new subtask with the same title can't take one over.
        $claimed = collect($desired)->pluck('existing_subtask_id')->filter()->map(fn ($id) => (string) $id)->filter(fn ($id) => $existing->has($id))->flip()->all();
        $created = 0;
        $matched = 0;
        $createdTitles = [];

        foreach ($desired as $want) {
            $title = trim($want['title']);
            $id = (string) ($want['existing_subtask_id'] ?? '');
            $byId = $id !== '' && $existing->has($id);
            $current = $byId ? $existing->get($id) : $existing->first(fn ($s) => ! isset($claimed[(string) $s['_id']]) && $same($s['title'] ?? '', $title));

            if (! $current) {
                if (isset($createdTitles[$norm($title)])) {
                    continue;
                }
                $this->createSubTask($projectId, $taskId, $title, $want['assignee_employee_id'], $assignedByName);
                $createdTitles[$norm($title)] = true;
                $created++;

                continue;
            }

            $claimed[(string) $current['_id']] = true;
            $matched++;
            $patch = [];
            if ($byId && ! $same($current['title'] ?? '', $title)) {
                $patch['title'] = $title;
            }
            $have = $ids($current['assignedToId'] ?? []);
            $wanted = (string) $want['assignee_employee_id'];
            if (! empty($want['follow_owner']) && $have !== [] && $have === $owners && ! in_array($wanted, $have, true)) {
                $patch['assignedToId'] = [$wanted];
            }
            if ($patch) {
                $this->client->patch("/projects/{$projectId}/tasks/{$taskId}/subtasks/{$current['_id']}", $patch);
            }
        }

        $deleted = 0;
        $kept = [];
        foreach (array_map('strval', $removed) as $id) {
            $sub = $existing->get($id);
            if (! $sub || isset($claimed[$id])) {
                continue;
            }
            if (($sub['status'] ?? null) === 'Completed' || ! empty($sub['comments'])) {
                $kept[] = (string) ($sub['title'] ?? '');

                continue;
            }
            $this->deleteProjectSubTask($projectId, $taskId, $id);
            $deleted++;
        }

        return ['created'=>$created,'updated'=>$matched,'total'=>$created+$matched,'removed'=>$deleted,'kept'=>$kept];
    }
    private function track(PmCard $card,bool $existed,?string $oldStatus,int $oldComments=0):void{if(!$this->baseline)return;if(!$existed)PmActivity::record('created',$card);else{if($oldStatus!==$card->status)PmActivity::record('status_change',$card,['from'=>$oldStatus,'to'=>$card->status]);if((int)$card->comments_count>$oldComments)PmActivity::record('comment',$card,['count'=>(int)$card->comments_count-$oldComments]);}}
    /**
     * Convert one final meeting Work Item into the normal Project -> Tasks structure.
     * This method is intentionally backend-only; the existing Meeting Minutes UI remains unchanged.
     */
    public function syncMeetingWorkItem(
        string $projectId,
        string $title,
        string $description,
        ?string $ownerName,
        ?string $dueDate,
        array $actionItems,
        string $assignedByName,
    ): array {
        $employees = $this->employeeMap();
        $ownerId = $this->employeeIdForName($employees, $ownerName);

        if ($ownerName !== null && trim($ownerName) !== '' && $ownerId === null) {
            throw new RuntimeException("Meeting Work Item owner “{$ownerName}” was not found in Taskmandu employees.");
        }

        $project = $this->client->get("/projects/{$projectId}")['data'] ?? [];
        $existing = collect($project['tasks'] ?? [])->first(
            fn ($task) => mb_strtolower(trim((string) ($task['title'] ?? ''))) === mb_strtolower(trim($title))
        );

        $payload = [
            'title' => $title,
            'description' => $description,
            'assignedToId' => $ownerId ? [$ownerId] : [],
            'assignedByName' => $assignedByName,
            'dueDate' => $dueDate ?: now()->addWeek()->toDateString(),
            'status' => 'Assigned',
        ];

        if ($existing && !empty($existing['_id'])) {
            $this->client->patch("/projects/{$projectId}/tasks/{$existing['_id']}", $payload);
            $taskId = (string) $existing['_id'];
        } else {
            $res = $this->client->post("/projects/{$projectId}/tasks", $payload);
            $updatedProject = $res['data'] ?? [];
            $tasks = collect($updatedProject['tasks'] ?? []);
            $task = $tasks->last(fn ($t) => ($t['title'] ?? null) === $title) ?? $tasks->last() ?? [];
            $taskId = (string) ($task['_id'] ?? '');
            if ($taskId === '') {
                throw new RuntimeException("Taskmandu created meeting task “{$title}” but didn't return its task id.");
            }
        }

        $task = $this->getProjectTask($projectId, $taskId);
        $existingSubs = collect($task['subTasks'] ?? [])->keyBy(
            fn ($sub) => mb_strtolower(trim((string) ($sub['title'] ?? '')))
        );

        foreach ($actionItems as $action) {
            $subTitle = trim((string) ($action['task'] ?? ''));
            if ($subTitle === '') {
                continue;
            }

            $subOwner = trim((string) ($action['owner'] ?? $ownerName ?? ''));
            $subOwnerId = $this->employeeIdForName($employees, $subOwner);
            if ($subOwner !== '' && $subOwnerId === null) {
                throw new RuntimeException("Meeting Action Item owner “{$subOwner}” was not found in Taskmandu employees.");
            }

            $subPayload = [
                'title' => $subTitle,
                'assignedToId' => $subOwnerId ? [$subOwnerId] : [],
                'assignedByName' => $assignedByName,
                'status' => 'Assigned',
            ];
            if (!empty($action['due_date'])) {
                $subPayload['dueDate'] = $action['due_date'];
            }

            $key = mb_strtolower($subTitle);
            $current = $existingSubs->get($key);
            if ($current && !empty($current['_id'])) {
                $this->client->patch("/projects/{$projectId}/tasks/{$taskId}/subtasks/{$current['_id']}", $subPayload);
            } else {
                $this->client->post("/projects/{$projectId}/tasks/{$taskId}/subtasks", $subPayload);
            }
        }

        return ['task_id' => $taskId, 'created' => !$existing];
    }

    private function employeeIdForName(array $employees, ?string $name): ?string
    {
        $needle = mb_strtolower(trim((string) $name));
        if ($needle === '') {
            return null;
        }

        foreach ($employees as $id => $employeeName) {
            if (mb_strtolower(trim($employeeName)) === $needle) {
                return (string) $id;
            }
        }

        return null;
    }

    public function createTask(string $title,string $description,string $assigneeEmployeeId,string $dueDate,array $extra=[],string $fallbackLine=''):array{$extra=\App\Support\PmMedia::into($extra,$description);[$res,$fallback]=$this->postWithFallback('/tasks',['title'=>$title,'description'=>$description,'assignedToId'=>[$assigneeEmployeeId],'dueDate'=>$dueDate,'status'=>'Assigned'],$extra,$fallbackLine);return ['data'=>$res['data']??[],'fallback'=>$fallback];}
    public function createProjectTask(string $projectId,string $title,string $description,string $assigneeEmployeeId,string $assignedByName,string $dueDate,array $extra=[],string $fallbackLine=''):array{$extra=\App\Support\PmMedia::into($extra,$description);[$res,$fallback]=$this->postWithFallback("/projects/{$projectId}/tasks",['title'=>$title,'description'=>$description,'assignedToId'=>[$assigneeEmployeeId],'assignedByName'=>$assignedByName,'dueDate'=>$dueDate,'status'=>'Assigned'],$extra,$fallbackLine);$project=$res['data']??[];$tasks=collect($project['tasks']??[]);$task=$tasks->last(fn($t)=>($t['title']??null)===$title)??$tasks->last()??[];return ['project'=>$project,'task'=>$task,'fallback'=>$fallback];}
    private function postWithFallback(string $path,array $base,array $extra,string $fallbackLine):array{$extra=array_filter($extra,fn($v)=>$v!==null&&$v!==[]&&$v!=='');if(!$extra)return[$this->client->post($path,$base),false];try{return[$this->client->post($path,$base+$extra),false];}catch(RuntimeException $e){if(!preg_match('/\((400|422)\)/',$e->getMessage()))throw $e;$base['description']=trim(($base['description']??'')."\n\n".$fallbackLine);return[$this->client->post($path,$base),true];}}
    public function listEmployees():array{return collect($this->client->paginate('/employees'))->filter(fn($e)=>is_array($e)&&!empty($e['employeeId'])&&($e['status']??'Active')!=='Archived')->map(fn($e)=>['employeeId'=>$e['employeeId'],'id'=>$e['_id']??null,'name'=>trim($e['firstName'].' '.$e['lastName']),'designation'=>$e['designation']??null])->values()->all();}

    /** Deletes a ticket the PM pushed, by the exact Taskmandu id recorded at push time. */
    public function deletePushedTask(string $taskId, ?string $projectId = null): void
    {
        $path = $projectId ? "/projects/{$projectId}/tasks/{$taskId}" : "/tasks/{$taskId}";
        $this->client->delete($path);
    }
}
