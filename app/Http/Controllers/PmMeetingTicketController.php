<?php

namespace App\Http\Controllers;

use App\Models\PmActivity;
use App\Models\PmCard;
use App\Models\PmIntake;
use App\Models\PmIntakeTaskLink;
use App\Services\Pm\TaskmanduSync;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use RuntimeException;

class PmMeetingTicketController extends Controller
{
    public function __construct(private TaskmanduSync $taskmandu) {}

    public function push(Request $request): JsonResponse
    {
        $data = Validator::make($request->all(), [
            'intake_id'=>'nullable|integer|exists:pm_intakes,id',
            'tickets'=>'required|array|min:1|max:30','tickets.*.title'=>'required|string|max:200','tickets.*.description'=>'nullable|string|max:3000','tickets.*.level'=>'nullable|string|max:30','tickets.*.estimate_hours'=>'nullable|numeric|min:0|max:1000','tickets.*.priority'=>['nullable',Rule::in(['Low','Medium','High','Critical'])],'tickets.*.assignee_employee_id'=>'required|string|max:100','tickets.*.due_date'=>'nullable|date_format:Y-m-d','tickets.*.project_id'=>['nullable','regex:/^[0-9a-fA-F]{24}$/'],'tickets.*.project_name'=>'nullable|string|max:200','tickets.*.project_confirmed'=>'boolean','tickets.*.attachments'=>'nullable|array|max:50','tickets.*.attachments.*.name'=>'required|string|max:200','tickets.*.attachments.*.size'=>'nullable|string|max:50','tickets.*.attachments.*.url'=>'required|url|max:1000','tickets.*.subtasks'=>'nullable|array|max:50','tickets.*.subtasks.*.title'=>'required|string|max:300','tickets.*.subtasks.*.assignee_employee_id'=>'required|string|max:100','tickets.*.subtasks.*.due_date'=>'nullable|date_format:Y-m-d',
        ])->validate();

        $intake = ! empty($data['intake_id']) ? PmIntake::query()->with('taskLinks')->findOrFail($data['intake_id']) : null;
        if ($intake) {
            $acceptedStatus = $intake->kind === 'request' ? 'approved' : 'accepted';
            abort_unless(in_array($intake->status, [$acceptedStatus, 'planned'], true), 422, 'Approve or accept this item before creating Taskmandu tasks.');
            abort_unless($intake->linked_project_id, 422, 'Choose a Taskmandu project for this request before creating tasks.');
            foreach ($data['tickets'] as $ticket) {
                abort_unless(
                    ($ticket['project_id'] ?? null) === $intake->linked_project_id && ! empty($ticket['project_confirmed']),
                    422,
                    'Every task from this request must stay in its matched Taskmandu project.',
                );
            }
        }

        $publication = $this->publishTickets($data['tickets'], \App\Support\PmAssignedBy::name($request), true);
        $results = $publication['results'];
        $ok = collect($results)->where('ok', true);

        if ($intake && $ok->isNotEmpty()) {
            foreach ($ok as $result) {
                $ticket = $data['tickets'][$result['index']];
                $taskId = (string) ($result['task_id'] ?? '');
                if ($taskId === '') {
                    continue;
                }
                $projectId = (string) $ticket['project_id'];
                $card = ! empty($result['card_id']) ? PmCard::query()->find($result['card_id']) : null;
                PmIntakeTaskLink::query()->updateOrCreate(
                    ['intake_id' => $intake->id, 'task_id' => $taskId],
                    [
                        'project_id' => $projectId,
                        'project_name' => $card?->project_name ?? ($ticket['project_name'] ?? $intake->linked_project_name),
                        'card_id' => $card?->id,
                        'title' => $ticket['title'],
                        'url' => $card?->url,
                    ],
                );
            }

            $firstLink = $intake->taskLinks()->first();
            $intake->update([
                'status' => 'planned',
                'linked_task_id' => $firstLink?->task_id ?? $ok->first()['task_id'] ?? null,
                'updated_by' => $request->user()?->id,
            ]);
        }

        $updated=$ok->where('action','updated')->count(); $newlyCreated=$ok->where('action','created')->count();
        return response()->json([
            'results'=>$results,
            'created'=>$ok->count(),
            'newly_created'=>$newlyCreated,
            'updated'=>$updated,
            'failed'=>count($results)-$ok->count(),
            'intake_status' => $intake?->fresh()->status,
            'intake_task_links' => $intake?->fresh()->load('taskLinks.card')->taskLinks->map(fn (PmIntakeTaskLink $link) => [
                'id' => $link->id, 'project_id' => $link->project_id, 'project_name' => $link->project_name,
                'task_id' => $link->task_id, 'card_id' => $link->card_id, 'title' => $link->title, 'url' => $link->url,
                'status' => $link->card?->status, 'assignee' => $link->card?->assignee, 'due_at' => $link->card?->due_at?->toDateString(),
            ])->values(),
        ]);
    }

    /**
     * Shared Taskmandu publisher used by Brief to tickets and approved weekly batches.
     * Weekly batches pass $updateExisting=false so an existing task is never silently overwritten.
     */
    public function publishTickets(array $tickets, string $assignedBy, bool $updateExisting = true): array
    {
        // Taskmandu identifies people by database id, not by the EMP-### code.
        $tickets = array_map(function ($ticket) {
            $ticket['assignee_employee_id'] = $this->taskmandu->mongoIdFor((string) $ticket['assignee_employee_id']);
            foreach ($ticket['subtasks'] ?? [] as $index => $subtask) {
                $ticket['subtasks'][$index]['assignee_employee_id'] = $this->taskmandu->mongoIdFor((string) $subtask['assignee_employee_id']);
            }
            return $ticket;
        }, $tickets);

        $employees = $this->taskmandu->employeeMap();
        $results = [];
        foreach ($tickets as $index => $ticket) {
            try {
                $results[] = ['index' => $index] + $this->pushOne($ticket, $employees, $assignedBy, $updateExisting);
            } catch (\Throwable $error) {
                $results[] = ['index' => $index, 'ok' => false, 'error' => $error->getMessage()];
            }
        }

        $ok = collect($results)->where('ok', true);

        return [
            'results' => $results,
            'created' => $ok->count(),
            'newly_created' => $ok->where('action', 'created')->count(),
            'updated' => $ok->where('action', 'updated')->count(),
            'failed' => count($results) - $ok->count(),
        ];
    }

    private function pushOne(array $ticket,array $employees,string $assignedBy,bool $updateExisting = true):array
    {
        $projectId=$ticket['project_id']??null; $subtasks=$ticket['subtasks']??[];
        if(!$projectId && $subtasks) throw new RuntimeException('A meeting Work Item with Action Items must have a confirmed project so its Subtasks can be created.');
        if($projectId && empty($ticket['project_confirmed'])) throw new RuntimeException('Project confirmation is required before this Work Item can be pushed.');
        $assigneeId=$ticket['assignee_employee_id']; $dueGiven=$ticket['due_date']??null; $due=$dueGiven??now()->addWeek()->toDateString(); $priority=$ticket['priority']??'Medium'; $hours=isset($ticket['estimate_hours'])?(float)$ticket['estimate_hours']:null; $level=$ticket['level']??null; $extra=['priority'=>$priority,'estimatedHours'=>$hours,'tags'=>$level?[$level]:[],'attachments'=>array_values($ticket['attachments']??[])]; $fallback='Level: '.($level?:'-').' | Est: '.($hours??'?').'h | Priority: '.$priority;

        // A task we already hold the Taskmandu id for is found by that id, so renaming it updates it instead of looking like a new task.
        $byId=! empty($ticket['existing_task_id']) ? PmCard::query()->where('task_id',(string)$ticket['existing_task_id'])->first() : null;
        if($byId && $byId->project_id) $projectId=$byId->project_id;
        // Without an id, a same-title task only counts as the same task when it belongs to the same person.
        $sameOwner = function ($c) use ($assigneeId, $employees) {
            if (! $assigneeId) {
                return true;
            }
            $have = mb_strtolower(trim((string) $c->assignee));
            $want = [mb_strtolower((string) $assigneeId), mb_strtolower(trim((string) ($employees[$assigneeId] ?? '')))];

            return $have === '' || in_array($have, $want, true);
        };
        $existing=$byId ?: ($projectId
            ? PmCard::query()->where('project_id',$projectId)->where('title',$ticket['title'])->whereNotNull('task_id')->get()->first($sameOwner)
            : PmCard::query()->whereNull('project_id')->where('title',$ticket['title'])->whereNotNull('task_id')->get()->first($sameOwner));

        if ($existing && ! $updateExisting) {
            throw new RuntimeException('A matching Taskmandu task already exists in this project. No duplicate was created.');
        }

        if($existing){
            // No date on the ticket (e.g. an overdue item whose past date was blanked): keep the task's own due date
            // instead of silently moving it a week out.
            $due=$dueGiven??($existing->due_at?->toDateString()??$due);
            $taskId=(string)$existing->task_id;
            if($projectId){
                $task=$this->taskmandu->getProjectTask($projectId,$taskId);
                $desc=trim($ticket['description']??''); if($desc==='' && ! empty($ticket['keep_description'])) $desc=trim((string)($task['description']??$existing->description??''));
                // Keep everyone already on the task when the owner is one of them; only a different owner replaces the list.
                $have=array_map(fn($a)=>is_array($a)?(string)($a['_id']??''):(string)$a,(array)($task['assignedToId']??[]));
                $res=$this->taskmandu->updateProjectTask($projectId,$taskId,$ticket['title'],$desc,in_array((string)$assigneeId,$have,true)?$have:$assigneeId,$assignedBy,$due,$extra);
                $subSync=$this->taskmandu->syncProjectTaskSubtasks($projectId,$taskId,$subtasks,$assignedBy,$task);
                $projectName=$existing->project_name??$ticket['project_name']??null; $updatedTasks=$res['data']['tasks']??[]; $task=collect($updatedTasks)->firstWhere('_id',$taskId)??$this->taskmandu->getProjectTask($projectId,$taskId); $subtasksCount=count($subtasks);
                $url=rtrim((string)config('services.taskmandu.frontend_url'),'/')."/projects/{$projectId}";
            } else {
                $res=$this->taskmandu->updateTask($taskId,$ticket['title'],trim($ticket['description']??''),$assigneeId,$due,$extra); $task=$res['data']??[]; $projectName=null; $subtasksCount=0; $subSync=['created'=>0,'updated'=>0,'total'=>0]; $url=rtrim((string)config('services.taskmandu.frontend_url'),'/')."/tasks/{$taskId}";
            }
            $attrs=['title'=>$ticket['title'],'description'=>$task['description']??$ticket['description']??'','assignee'=>$employees[$assigneeId]??$assigneeId,'status'=>$task['status']??$existing->status??'Assigned','priority'=>$task['priority']??$priority,'due_at'=>$task['dueDate']??$due,'estimated_hours'=>$task['estimatedHours']??$hours,'tags'=>$task['tags']??($level?[$level]:[]),'subtasks_count'=>$subtasksCount,'project_id'=>$projectId,'project_name'=>$projectName,'task_id'=>$taskId,'assigned_by'=>$assignedBy?:null,'url'=>$url,'last_activity_at'=>now()];
            $existing->fill($attrs)->save(); PmActivity::record('updated',$existing,['project'=>$projectName,'subtasks_created'=>$subSync['created']??0,'subtasks_updated'=>$subSync['updated']??0]);
            return ['ok'=>true,'action'=>'updated','task_id'=>$taskId,'card_id'=>$existing->id,'fields_fallback'=>false,'subtasks_created'=>$subSync['created']??0,'subtasks_updated'=>$subSync['updated']??0];
        }

        if($projectId){$res=$this->taskmandu->createProjectTask($projectId,$ticket['title'],trim($ticket['description']??''),$assigneeId,$assignedBy,$due,$extra,$fallback);$task=$res['task'];$taskId=$task['_id']??null;$projectName=$res['project']['name']??($ticket['project_name']??null);$externalId=$taskId?"project:{$projectId}:task:{$taskId}":null;$url=rtrim((string)config('services.taskmandu.frontend_url'),'/')."/projects/{$projectId}";}else{$res=$this->taskmandu->createTask($ticket['title'],trim($ticket['description']??''),$assigneeId,$due,$extra,$fallback);$task=$res['data'];$taskId=$task['_id']??null;$projectName=null;$externalId=$taskId?"task:{$taskId}":null;$url=$taskId?rtrim((string)config('services.taskmandu.frontend_url'),'/')."/tasks/{$taskId}":null;}
        if(!$taskId)throw new RuntimeException('Taskmandu created the task but did not return its task id.');
        $subtasksCreated=0; foreach($subtasks as $sub){$this->taskmandu->createSubTask($projectId,$taskId,trim($sub['title']),$sub['assignee_employee_id'],$assignedBy);$subtasksCreated++;}
        $attrs=['title'=>$ticket['title'],'description'=>$task['description']??($res['fallback']?trim(($ticket['description']??'')."\n\n".$fallback):($ticket['description']??'')),'assignee'=>$employees[$assigneeId]??$assigneeId,'status'=>$task['status']??'Assigned','priority'=>$task['priority']??($res['fallback']?null:$priority),'due_at'=>$due,'estimated_hours'=>$task['estimatedHours']??$hours,'tags'=>$task['tags']??($level?[$level]:[]),'subtasks_count'=>$subtasksCreated,'comments_count'=>0,'assigned_by'=>$assignedBy?:null,'project_id'=>$projectId,'project_name'=>$projectName,'task_id'=>$taskId,'url'=>$url,'last_activity_at'=>now()];
        $card=$externalId?PmCard::updateOrCreate(['external_id'=>$externalId],$attrs):PmCard::create($attrs); PmActivity::record('pushed',$card,['project'=>$projectName,'subtasks'=>$subtasksCreated]);
        return ['ok'=>true,'action'=>'created','status'=>$task['status']??null,'task_id'=>$taskId,'card_id'=>$card->id,'fields_fallback'=>$res['fallback'],'subtasks_created'=>$subtasksCreated,'subtasks_updated'=>0];
    }
}
