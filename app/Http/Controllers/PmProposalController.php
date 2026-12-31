<?php

namespace App\Http\Controllers;

use App\Models\PmProposal;
use App\Models\PmProposalReview;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Proposals the PM prepares for the boss and/or the business owner.
 * The boss and owners do not have to log in: the PM records their decision (approve, request changes, reject)
 * with their comment, and every step is kept in the decision trail.
 */
class PmProposalController extends Controller
{
    private const TYPES = ['project', 'feature', 'budget', 'hiring', 'process', 'marketing', 'other'];
    private const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
    private const ROLES = ['boss', 'business_owner'];
    private const EDITABLE = ['draft', 'changes_requested'];
    private const DECISIONS = ['approve', 'request_changes', 'reject'];

    public function index(): JsonResponse
    {
        $items = PmProposal::query()->with(['business:id,name', 'reviews'])->orderByDesc('updated_at')->orderByDesc('id')->get();
        return response()->json(['proposals' => $items->map(fn (PmProposal $p) => $this->present($p))->values()]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $data['created_by'] = $request->user()?->id;
        $data['updated_by'] = $request->user()?->id;
        $proposal = DB::transaction(function () use ($data) {
            $p = PmProposal::create($data + ['status' => 'draft', 'version' => 1]);
            $p->update(['reference' => 'PRP-' . str_pad((string) $p->id, 4, '0', STR_PAD_LEFT)]);
            return $p;
        });
        return response()->json(['proposal' => $this->present($proposal->fresh(['business:id,name', 'reviews']))], 201);
    }

    public function update(Request $request, PmProposal $proposal): JsonResponse
    {
        abort_unless(in_array($proposal->status, self::EDITABLE, true), 422, 'Only a draft, or a proposal where changes were requested, can be edited.');
        $proposal->fill($this->validated($request) + ['updated_by' => $request->user()?->id])->save();
        return response()->json(['proposal' => $this->present($proposal->fresh(['business:id,name', 'reviews']))]);
    }

    public function destroy(PmProposal $proposal): JsonResponse
    {
        abort_if($proposal->status === 'approved', 422, 'An approved proposal is a record of a decision and cannot be deleted. Withdraw it instead.');
        $proposal->delete();
        return response()->json(['deleted' => true]);
    }

    /** One endpoint for every step: submit, withdraw, reopen, comment and the three decisions. */
    public function act(Request $request, PmProposal $proposal): JsonResponse
    {
        $data = $request->validate([
            'action' => ['required', Rule::in(['submit', 'withdraw', 'reopen', 'comment', ...self::DECISIONS])],
            'role' => ['nullable', Rule::in(self::ROLES)],
            'actor_name' => 'nullable|string|max:160',
            'comment' => 'nullable|string|max:5000',
        ]);
        $action = $data['action'];
        $comment = trim((string) ($data['comment'] ?? '')) ?: null;
        if (in_array($action, ['request_changes', 'reject'], true)) {
            abort_if($comment === null, 422, 'Write what needs to change, or why it was rejected.');
        }
        if ($action === 'comment') abort_if($comment === null, 422, 'Write a comment first.');

        $updated = DB::transaction(function () use ($request, $proposal, $data, $action, $comment) {
            $p = PmProposal::query()->whereKey($proposal->id)->lockForUpdate()->firstOrFail();
            $role = 'pm';
            $version = $p->version;

            if ($action === 'submit') {
                abort_unless(in_array($p->status, self::EDITABLE, true), 422, 'Only a draft or a proposal with requested changes can be submitted.');
                abort_if(trim((string) $p->summary) === '', 422, 'Add a summary before submitting.');
                abort_if(! $p->audience, 422, 'Choose who must approve it.');
                if ($p->status === 'changes_requested') { $p->version = $version = $p->version + 1; $action = 'resubmit'; }
                $p->status = 'submitted';
                $p->submitted_at = now();
                $p->decided_at = null;
            } elseif ($action === 'withdraw') {
                abort_unless(in_array($p->status, ['draft', 'submitted', 'changes_requested'], true), 422, 'This proposal can no longer be withdrawn.');
                $p->status = 'withdrawn';
            } elseif ($action === 'reopen') {
                abort_unless(in_array($p->status, ['rejected', 'withdrawn'], true), 422, 'Only a rejected or withdrawn proposal can be reopened.');
                $p->status = 'draft';
                $p->version = $version = $p->version + 1;
                $p->decided_at = null;
            } elseif (in_array($action, self::DECISIONS, true)) {
                abort_unless($p->status === 'submitted', 422, 'Only a submitted proposal can be decided.');
                $role = $data['role'] ?? null;
                abort_if(! $role || ! in_array($role, $p->audience ?? [], true), 422, 'Choose who is deciding: the boss or the business owner named on this proposal.');
                if ($action === 'reject') { $p->status = 'rejected'; $p->decided_at = now(); }
                if ($action === 'request_changes') { $p->status = 'changes_requested'; }
            } else { // comment
                $role = $data['role'] ?? 'pm';
            }

            PmProposalReview::create([
                'proposal_id' => $p->id, 'version' => $version, 'actor_role' => $role, 'actor_name' => $data['actor_name'] ?? null,
                'action' => $action, 'comment' => $comment, 'created_by' => $request->user()?->id,
            ]);

            if ($action === 'approve') {
                $p->load('reviews');
                $states = $this->approvals($p);
                if (collect($p->audience)->every(fn ($r) => ($states[$r]['state'] ?? 'pending') === 'approved')) {
                    $p->status = 'approved';
                    $p->decided_at = now();
                }
            }
            $p->updated_by = $request->user()?->id;
            $p->save();
            return $p;
        });

        return response()->json(['proposal' => $this->present($updated->fresh(['business:id,name', 'reviews']))]);
    }

    /** Latest decision of each approver for the current version of the proposal. */
    private function approvals(PmProposal $p): array
    {
        $out = [];
        foreach ($p->audience ?? [] as $role) {
            $last = $p->reviews->where('version', $p->version)->where('actor_role', $role)->whereIn('action', self::DECISIONS)->last();
            $out[$role] = [
                'state' => match ($last?->action) { 'approve' => 'approved', 'request_changes' => 'changes_requested', 'reject' => 'rejected', default => 'pending' },
                'at' => $last?->created_at?->toIso8601String(),
                'by' => $last?->actor_name,
                'comment' => $last?->comment,
            ];
        }
        return $out;
    }

    private function present(PmProposal $p): array
    {
        $p->loadMissing('reviews');
        return $p->toArray() + ['approvals' => $this->approvals($p)];
    }

    private function validated(Request $request): array
    {
        $data = $request->validate([
            'title' => 'required|string|max:200',
            'business_id' => 'nullable|integer|exists:pm_businesses,id',
            'proposal_type' => ['required', Rule::in(self::TYPES)],
            'priority' => ['required', Rule::in(self::PRIORITIES)],
            'audience' => 'required|array|min:1|max:2',
            'audience.*' => ['required', 'distinct', Rule::in(self::ROLES)],
            'prepared_by' => 'nullable|string|max:160',
            'summary' => 'nullable|string|max:5000',
            'problem' => 'nullable|string|max:20000',
            'proposed_solution' => 'nullable|string|max:30000',
            'deliverables' => 'nullable|string|max:20000',
            'expected_benefit' => 'nullable|string|max:20000',
            'risks' => 'nullable|string|max:20000',
            'budget_amount' => 'nullable|numeric|min:0|max:9999999999',
            'estimated_hours' => 'nullable|integer|min:0|max:1000000',
            'start_date' => 'nullable|date_format:Y-m-d',
            'target_date' => 'nullable|date_format:Y-m-d|after_or_equal:start_date',
            'decision_due' => 'nullable|date_format:Y-m-d',
        ]);
        $data['audience'] = array_values($data['audience']);
        return $data;
    }
}
