<?php

namespace App\Http\Controllers;

use App\Models\PmOperationDiscovery;
use App\Models\PmOperationPlan;
use App\Models\PmOperationPlanRevision;
use App\Services\Pm\AssistantService;
use App\Services\Pm\R2Client;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\Process\Process;
use Throwable;
use ZipArchive;

class PmOperationDiscoveryController extends Controller
{
    private const PRIORITIES = ['urgent', 'high', 'medium', 'low'];

    public function __construct(
        private AssistantService $assistant,
        private R2Client $r2,
    ) {}

    public function page(string $token)
    {
        abort_unless(preg_match('/^[A-Za-z0-9]{40,80}$/', $token), 404);

        return Inertia::render('OwnerDiscovery', ['token' => $token]);
    }

    public function show(Request $request, PmOperationPlan $plan): JsonResponse
    {
        return response()->json(['discovery' => $this->present($this->record($plan, $request))]);
    }

    public function update(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $data = $request->validate([
            'owner_name' => 'sometimes|nullable|string|max:160',
            'owner_email' => 'sometimes|nullable|email|max:255',
            'answers' => 'sometimes|array|max:30',
            'answers.*' => 'nullable|string|max:12000',
            'research_notes' => 'sometimes|nullable|string|max:50000',
            'pasted_report' => 'sometimes|nullable|string|max:100000',
        ]);

        $discovery = $this->record($plan, $request);
        $discovery->fill($data);
        $discovery->updated_by = $request->user()?->id;
        $discovery->save();

        return response()->json(['discovery' => $this->present($discovery->fresh())]);
    }

    public function shareLink(Request $request, PmOperationPlan $plan): JsonResponse
    {
        $discovery = $this->record($plan, $request);
        $token = Str::random(64);
        $discovery->invite_token_hash = hash('sha256', $token);
        $discovery->invite_expires_at = now()->addDays(30);
        $discovery->updated_by = $request->user()?->id;
        $discovery->save();

        return response()->json([
            'url' => url('/owner-discovery/'.$token),
            'expires_at' => $discovery->invite_expires_at?->toIso8601String(),
        ]);
    }

    public function uploadDocument(Request $request, PmOperationPlan $plan): JsonResponse
    {
        return $this->storeDocument($request, $this->record($plan, $request), false);
    }

    public function publicUploadDocument(Request $request, string $token): JsonResponse
    {
        return $this->storeDocument($request, $this->findByToken($token), true);
    }

    private function storeDocument(Request $request, PmOperationDiscovery $discovery, bool $public): JsonResponse
    {
        $maxKb = max(1, (int) config('services.r2.max_mb', 10)) * 1024;
        $request->validate(['file' => ['required', 'file', 'max:'.$maxKb, 'mimes:pdf,docx,txt,md,csv']]);

        $file = $request->file('file');
        try {
            $extracted = $this->extractText($file->getRealPath(), strtolower($file->getClientOriginalExtension()));
        } catch (Throwable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $ext = strtolower($file->getClientOriginalExtension() ?: 'bin');
        $base = Str::slug(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME)) ?: 'document';
        $key = 'pm/discovery/'.date('Y/m').'/'.Str::lower(Str::random(12)).'-'.Str::limit($base, 60, '').'.'.$ext;
        $mime = $file->getMimeType() ?: 'application/octet-stream';

        $storageNote = null;
        try {
            $this->r2->put($key, (string) file_get_contents($file->getRealPath()), $mime);
        } catch (Throwable $e) {
            // Keep the extracted content usable even when the bucket permission is not configured.
            report($e);
            $storageNote = 'Text was extracted and saved in the discovery record, but the original file could not be stored in Cloudflare R2.';
        }

        $documents = $discovery->documents ?? [];
        $document = [
            'name' => mb_substr($file->getClientOriginalName(), 0, 200),
            'size' => $this->human((int) $file->getSize()),
            'url' => $storageNote ? null : $this->r2->publicUrl($key),
            'storage_note' => $storageNote,
            'mime' => $mime,
            'uploaded_at' => now()->toIso8601String(),
            'extracted_text' => Str::limit(trim($extracted), 60000, ''),
        ];
        $documents[] = $document;
        $discovery->documents = array_slice($documents, -20);
        $discovery->updated_by = $request->user()?->id;
        $discovery->save();

        $publicDocument = collect($document)->except('extracted_text')->all();
        return response()->json($public
            ? ['document' => $publicDocument]
            : ['discovery' => $this->present($discovery->fresh())], 201);
    }

    public function generate(Request $request, PmOperationPlan $plan): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Create or return the plan to a draft before generating a replacement strategy.');

        $discovery = $this->record($plan, $request);
        $documentText = collect($discovery->documents ?? [])
            ->pluck('extracted_text')->filter()->implode("\n\n--- DOCUMENT ---\n\n");

        $context = [
            'business' => $plan->business?->only(['name', 'description']),
            'goal' => $plan->goal?->only(['title', 'description', 'goal_type', 'target_date', 'priority']),
            'plan_title' => $plan->title,
            'owner' => ['name' => $discovery->owner_name, 'email' => $discovery->owner_email],
            'questionnaire_answers' => $discovery->answers ?? [],
            'research_notes' => Str::limit((string) $discovery->research_notes, 30000, ''),
            'pasted_owner_report' => Str::limit((string) $discovery->pasted_report, 50000, ''),
            'uploaded_document_text' => Str::limit($documentText, 50000, ''),
        ];

        try {
            $result = $this->assistant->generateOperationPlan($context);
            $draft = $this->normaliseDraft($result['draft'] ?? []);
        } catch (Throwable $e) {
            report($e);
            return response()->json(['message' => 'AI could not prepare the strategy. '.$e->getMessage()], 422);
        }

        $discovery->ai_draft = $draft;
        $discovery->ai_provider = $result['provider'] ?? null;
        $discovery->ai_model = $result['model'] ?? null;
        $discovery->ai_generated_at = now();
        $discovery->updated_by = $request->user()?->id;
        $discovery->save();

        return response()->json([
            'draft' => $draft,
            'generated_at' => $discovery->ai_generated_at?->toIso8601String(),
            'provider' => $discovery->ai_provider,
            'model' => $discovery->ai_model,
        ]);
    }

    public function applyDraft(Request $request, PmOperationPlan $plan): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Only a draft or change-requested plan can be replaced by an AI draft.');
        $discovery = PmOperationDiscovery::query()->where('plan_id', $plan->id)->firstOrFail();
        $draft = $discovery->ai_draft;
        abort_unless(is_array($draft) && ! empty($draft['phases']), 422, 'Generate an AI strategy preview before applying it.');

        DB::transaction(function () use ($plan, $discovery, $draft, $request) {
            $this->storeRevision($plan, 'before_ai_apply', 'Saved before applying the AI-generated strategy', $request->user()?->id);
            $notes = [];
            if (! empty($draft['success_metrics'])) $notes[] = "Success measures:\n- ".implode("\n- ", $draft['success_metrics']);
            if (! empty($draft['assumptions'])) $notes[] = "Assumptions to verify:\n- ".implode("\n- ", $draft['assumptions']);
            if (! empty($draft['missing_information'])) $notes[] = "Information still needed:\n- ".implode("\n- ", $draft['missing_information']);
            if (! empty($draft['owner_follow_up_questions'])) $notes[] = "Owner follow-up questions:\n- ".implode("\n- ", $draft['owner_follow_up_questions']);

            $plan->fill([
                'objective' => $draft['objective'] ?? $plan->objective,
                'background' => $draft['research_summary'] ?? $plan->background,
                'proposed_approach' => trim(($draft['executive_summary'] ?? '')."\n\n".($draft['proposed_approach'] ?? '')),
                'resource_requirements' => $draft['resource_requirements'] ?? $plan->resource_requirements,
                'expected_outcomes' => $draft['expected_outcomes'] ?? $plan->expected_outcomes,
                'risks' => $draft['risks'] ?? $plan->risks,
                'proposed_tasks' => $draft['phases'],
                'timeline' => $draft['timeline'] ?? [],
                'additional_notes' => trim(collect([(string) $plan->additional_notes, implode("\n\n", $notes)])->filter()->implode("\n\n")),
                'updated_by' => $request->user()?->id,
            ])->save();

            $discovery->ai_applied_at = now();
            $discovery->updated_by = $request->user()?->id;
            $discovery->save();
        });

        return response()->json(['applied' => true]);
    }

    public function restoreRevision(Request $request, PmOperationPlan $plan, PmOperationPlanRevision $revision): JsonResponse
    {
        abort_unless(in_array($plan->status, ['draft', 'changes_requested'], true), 422, 'Only draft plans can restore a previous revision.');
        abort_unless((int) $revision->plan_id === (int) $plan->id, 404, 'That revision does not belong to this plan.');

        $snapshot = $revision->snapshot ?? [];
        $fields = [
            'business_id', 'goal_id', 'title', 'priority', 'objective', 'background', 'proposed_approach',
            'proposed_tasks', 'timeline', 'resource_requirements', 'expected_outcomes', 'risks',
            'boss_comments', 'approval_notes', 'additional_notes',
        ];
        DB::transaction(function () use ($plan, $snapshot, $fields, $request, $revision) {
            $this->storeRevision($plan, 'before_restore', 'Saved current state before restoring revision '.$revision->revision_number, $request->user()?->id);
            $plan->fill(collect($snapshot)->only($fields)->all());
            $plan->updated_by = $request->user()?->id;
            $plan->save();
        });

        return response()->json(['restored' => true]);
    }

    public function publicShow(string $token): JsonResponse
    {
        $discovery = $this->findByToken($token);
        $plan = $discovery->plan()->with('business:id,name')->firstOrFail();

        return response()->json([
            'plan_title' => $plan->title,
            'business_name' => $plan->business?->name,
            'owner_name' => $discovery->owner_name,
            'owner_email' => $discovery->owner_email,
            'answers' => $discovery->answers ?? [],
            'follow_up_questions' => (array) data_get($discovery->ai_draft, 'owner_follow_up_questions', []),
            'research_notes' => $discovery->research_notes,
            'pasted_report' => $discovery->pasted_report,
            'documents' => collect($discovery->documents ?? [])->map(fn ($doc) => collect($doc)->except('extracted_text')->all())->values()->all(),
            'submitted_at' => $discovery->submitted_at?->toIso8601String(),
        ]);
    }

    public function publicUpdate(Request $request, string $token): JsonResponse
    {
        $discovery = $this->findByToken($token);
        $data = $request->validate([
            'owner_name' => 'nullable|string|max:160',
            'owner_email' => 'nullable|email|max:255',
            'answers' => 'required|array|max:30',
            'answers.*' => 'nullable|string|max:12000',
            'research_notes' => 'nullable|string|max:30000',
            'pasted_report' => 'nullable|string|max:100000',
            'submit' => 'nullable|boolean',
        ]);

        if (! empty($data['submit']) && trim((string) ($data['owner_name'] ?? '')) === '') {
            return response()->json(['message' => 'Please enter your name before submitting the discovery responses.'], 422);
        }

        $discovery->owner_name = $data['owner_name'] ?? $discovery->owner_name;
        $discovery->owner_email = $data['owner_email'] ?? null;
        $discovery->answers = $data['answers'];
        $discovery->research_notes = $data['research_notes'] ?? null;
        $discovery->pasted_report = $data['pasted_report'] ?? null;
        if (! empty($data['submit'])) $discovery->submitted_at = now();
        $discovery->save();

        return response()->json(['saved' => true, 'submitted_at' => $discovery->submitted_at?->toIso8601String()]);
    }

    private function record(PmOperationPlan $plan, Request $request): PmOperationDiscovery
    {
        return PmOperationDiscovery::query()->firstOrCreate(
            ['plan_id' => $plan->id],
            ['created_by' => $request->user()?->id, 'updated_by' => $request->user()?->id]
        );
    }

    private function findByToken(string $token): PmOperationDiscovery
    {
        abort_unless(preg_match('/^[A-Za-z0-9]{40,80}$/', $token), 404);
        $discovery = PmOperationDiscovery::query()
            ->where('invite_token_hash', hash('sha256', $token))
            ->where('invite_expires_at', '>', now())
            ->first();

        abort_unless($discovery, 404, 'This owner discovery link is invalid or has expired. Ask your project coordinator for a new link.');

        return $discovery;
    }

    private function present(PmOperationDiscovery $discovery): array
    {
        $documents = collect($discovery->documents ?? [])->map(fn ($doc) => collect($doc)->except('extracted_text')->all())->values()->all();

        return [
            'id' => $discovery->id,
            'plan_id' => $discovery->plan_id,
            'owner_name' => $discovery->owner_name,
            'owner_email' => $discovery->owner_email,
            'answers' => $discovery->answers ?? [],
            'research_notes' => $discovery->research_notes,
            'pasted_report' => $discovery->pasted_report,
            'documents' => $documents,
            'ai_draft' => $discovery->ai_draft,
            'ai_provider' => $discovery->ai_provider,
            'ai_model' => $discovery->ai_model,
            'ai_generated_at' => $discovery->ai_generated_at?->toIso8601String(),
            'ai_applied_at' => $discovery->ai_applied_at?->toIso8601String(),
            'submitted_at' => $discovery->submitted_at?->toIso8601String(),
        ];
    }

    private function extractText(string $path, string $extension): string
    {
        if (in_array($extension, ['txt', 'md', 'csv'], true)) {
            return (string) file_get_contents($path);
        }

        if ($extension === 'docx') {
            if (! class_exists(ZipArchive::class)) {
                throw new \RuntimeException('DOCX text extraction is unavailable on this server. Copy the report text into the paste field instead.');
            }
            $zip = new ZipArchive();
            if ($zip->open($path) !== true) throw new \RuntimeException('The Word document could not be opened.');
            $xml = $zip->getFromName('word/document.xml');
            $zip->close();
            if (! is_string($xml) || $xml === '') throw new \RuntimeException('The Word document has no readable document text.');
            $xml = preg_replace('~</w:p>~', "\n", $xml);
            $xml = preg_replace('~<w:tab[^>]*/>~', "\t", $xml);
            return trim(html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8'));
        }

        if ($extension === 'pdf') {
            try {
                $process = new Process(['pdftotext', '-layout', $path, '-']);
                $process->setTimeout(30);
                $process->run();
                if ($process->isSuccessful() && trim($process->getOutput()) !== '') return $process->getOutput();
            } catch (Throwable) {
                // The server may not include Poppler; the user can paste the PDF text below.
            }
            throw new \RuntimeException('PDF text extraction is not available on this server. Copy the report text from the PDF and paste it below; the uploaded file itself was not saved.');
        }

        throw new \RuntimeException('Use a DOCX, PDF, TXT, Markdown or CSV document.');
    }

    private function normaliseDraft(array $draft): array
    {
        $phases = [];
        foreach (array_slice((array) ($draft['phases'] ?? []), 0, 15) as $phase) {
            if (! is_array($phase) || trim((string) ($phase['title'] ?? '')) === '') continue;
            $checklist = [];
            foreach (array_slice((array) ($phase['checklist'] ?? []), 0, 30) as $item) {
                $text = trim(is_array($item) ? (string) ($item['text'] ?? '') : (string) $item);
                if ($text !== '') $checklist[] = ['text' => Str::limit($text, 500, ''), 'done' => false];
            }
            $suggestions = [];
            foreach (array_slice((array) ($phase['work_suggestions'] ?? []), 0, 12) as $work) {
                if (! is_array($work) || trim((string) ($work['title'] ?? '')) === '') continue;
                $suggestions[] = [
                    'title' => Str::limit(trim((string) $work['title']), 200, ''),
                    'description' => Str::limit(trim((string) ($work['description'] ?? '')), 5000, ''),
                    'priority' => $this->priority((string) ($work['priority'] ?? 'medium')),
                    'acceptance_criteria' => array_values(array_filter(array_map(fn ($v) => Str::limit(trim((string) $v), 500, ''), (array) ($work['acceptance_criteria'] ?? [])))),
                    'dependencies' => Str::limit(trim((string) ($work['dependencies'] ?? '')), 2000, ''),
                ];
            }
            $phases[] = [
                'title' => Str::limit(trim((string) $phase['title']), 200, ''),
                'description' => Str::limit(trim((string) ($phase['description'] ?? '')), 5000, ''),
                'responsible' => Str::limit(trim((string) ($phase['responsible'] ?? '')), 160, ''),
                'due_date' => $this->dateOrNull($phase['due_date'] ?? null),
                'priority' => $this->priority((string) ($phase['priority'] ?? 'medium')),
                'dependencies' => Str::limit(trim((string) ($phase['dependencies'] ?? '')), 2000, ''),
                'notes' => Str::limit(trim((string) ($phase['notes'] ?? '')), 3000, ''),
                'checklist' => $checklist,
                'work_suggestions' => $suggestions,
                'task_links' => [],
            ];
        }
        if (! $phases) throw new \RuntimeException('AI returned no usable strategic phases. Add more owner information and try again.');

        $timeline = [];
        foreach (array_slice((array) ($draft['timeline'] ?? []), 0, 30) as $item) {
            if (! is_array($item) || trim((string) ($item['milestone'] ?? '')) === '') continue;
            $timeline[] = [
                'milestone' => Str::limit(trim((string) $item['milestone']), 200, ''),
                'date' => $this->dateOrNull($item['date'] ?? null),
                'notes' => Str::limit(trim((string) ($item['notes'] ?? '')), 3000, ''),
                'done' => false,
            ];
        }

        return [
            'executive_summary' => Str::limit(trim((string) ($draft['executive_summary'] ?? '')), 12000, ''),
            'research_summary' => Str::limit(trim((string) ($draft['research_summary'] ?? '')), 20000, ''),
            'objective' => Str::limit(trim((string) ($draft['objective'] ?? '')), 12000, ''),
            'proposed_approach' => Str::limit(trim((string) ($draft['proposed_approach'] ?? '')), 20000, ''),
            'resource_requirements' => Str::limit(trim((string) ($draft['resource_requirements'] ?? '')), 20000, ''),
            'expected_outcomes' => Str::limit(trim((string) ($draft['expected_outcomes'] ?? '')), 20000, ''),
            'risks' => Str::limit(trim((string) ($draft['risks'] ?? '')), 20000, ''),
            'success_metrics' => $this->stringList($draft['success_metrics'] ?? []),
            'assumptions' => $this->stringList($draft['assumptions'] ?? []),
            'missing_information' => $this->stringList($draft['missing_information'] ?? []),
            'owner_follow_up_questions' => $this->stringList($draft['owner_follow_up_questions'] ?? []),
            'phases' => $phases,
            'timeline' => $timeline,
        ];
    }

    private function stringList(mixed $values): array
    {
        return array_slice(array_values(array_filter(array_map(fn ($v) => Str::limit(trim((string) $v), 1000, ''), (array) $values))), 0, 30);
    }

    private function priority(string $value): string
    {
        $value = strtolower(trim($value));
        if ($value === 'critical') $value = 'urgent';
        return in_array($value, self::PRIORITIES, true) ? $value : 'medium';
    }

    private function dateOrNull(mixed $value): ?string
    {
        $value = trim((string) $value);
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) return null;
        try { return \Carbon\Carbon::createFromFormat('Y-m-d', $value)?->format('Y-m-d'); }
        catch (Throwable) { return null; }
    }

    private function storeRevision(PmOperationPlan $plan, string $event, string $reason, ?int $userId): void
    {
        $snapshot = $plan->only([
            'business_id', 'goal_id', 'title', 'priority', 'status', 'objective', 'background',
            'proposed_approach', 'proposed_tasks', 'timeline', 'resource_requirements',
            'expected_outcomes', 'risks', 'boss_comments', 'approval_notes', 'additional_notes',
        ]);
        $next = ((int) PmOperationPlanRevision::query()->where('plan_id', $plan->id)->max('revision_number')) + 1;
        PmOperationPlanRevision::create([
            'plan_id' => $plan->id,
            'revision_number' => $next,
            'snapshot' => $snapshot,
            'event' => $event,
            'change_reason' => $reason,
            'created_by' => $userId,
        ]);
    }

    private function human(int $bytes): string
    {
        return $bytes >= 1048576 ? round($bytes / 1048576, 1).' MB' : max(1, (int) round($bytes / 1024)).' KB';
    }
}
