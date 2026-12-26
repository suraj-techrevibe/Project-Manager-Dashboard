<?php

namespace Tests\Feature;

use App\Models\PmOperationDiscovery;
use App\Models\PmOperationPlan;
use App\Models\PmOperationPlanRevision;
use App\Models\User;
use App\Services\Pm\R2Client;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class PmOperationDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_owner_link_is_hashed_and_owner_can_save_and_submit_discovery_without_a_pm_login(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user);
        $planId = $this->postJson('/pm/api/operation/plans', ['title' => 'Cleaning business discovery'])
            ->assertCreated()->json('plan.id');

        $this->getJson('/pm/api/operation/plans/'.$planId.'/discovery')
            ->assertOk()->assertJsonPath('discovery.plan_id', $planId);

        $this->patchJson('/pm/api/operation/plans/'.$planId.'/discovery', [
            'owner_name' => 'Business Owner',
            'owner_email' => 'owner@example.com',
            'answers' => ['enquiry_workflow' => 'Customers call and send website enquiries.'],
            'research_notes' => 'Website: https://example.com',
            'pasted_report' => 'Current workflow and business research.',
        ])->assertOk()->assertJsonPath('discovery.owner_name', 'Business Owner');

        $url = $this->postJson('/pm/api/operation/plans/'.$planId.'/discovery/share-link')
            ->assertOk()->json('url');
        $token = basename(parse_url($url, PHP_URL_PATH));
        $discovery = PmOperationDiscovery::where('plan_id', $planId)->firstOrFail();
        $this->assertNotSame($token, $discovery->invite_token_hash);
        $this->assertSame(hash('sha256', $token), $discovery->invite_token_hash);

        auth()->logout();
        $this->getJson('/pm/api/public/discovery/'.$token)
            ->assertOk()
            ->assertJsonPath('plan_title', 'Cleaning business discovery')
            ->assertJsonPath('owner_name', 'Business Owner')
            ->assertJsonPath('answers.enquiry_workflow', 'Customers call and send website enquiries.');

        $this->putJson('/pm/api/public/discovery/'.$token, [
            'owner_name' => 'Business Owner',
            'owner_email' => 'owner@example.com',
            'answers' => [
                'enquiry_workflow' => 'Calls, emails and website forms are checked manually.',
                'booking_scheduling' => 'The owner uses a shared spreadsheet.',
            ],
            'research_notes' => 'Owner confirmed current tools.',
            'pasted_report' => 'Expanded owner report.',
            'submit' => true,
        ])->assertOk()->assertJsonPath('saved', true);

        $this->assertNotNull($discovery->fresh()->submitted_at);
        $this->assertSame('Expanded owner report.', $discovery->fresh()->pasted_report);
        $this->getJson('/pm/api/public/discovery/not-a-valid-token')->assertNotFound();
    }

    public function test_applying_ai_strategy_saves_a_revision_and_restore_returns_to_the_previous_plan(): void
    {
        $this->actingAs(User::factory()->create());
        $planId = $this->postJson('/pm/api/operation/plans', [
            'title' => 'Cleaning business strategy',
            'objective' => 'Initial objective',
            'additional_notes' => 'Preserve this owner-provided note during AI apply.',
            'proposed_tasks' => [[
                'title' => 'Original phase',
                'checklist' => [['text' => 'Original strategy check', 'done' => false]],
            ]],
        ])->assertCreated()->json('plan.id');

        PmOperationDiscovery::create([
            'plan_id' => $planId,
            'ai_draft' => [
                'executive_summary' => 'Improve the customer and operations journey.',
                'research_summary' => 'The owner relies on manual processes.',
                'objective' => 'Create a consistent digital operating workflow.',
                'proposed_approach' => 'Improve enquiry, quotation and booking operations.',
                'resource_requirements' => 'Owner input and development capacity.',
                'expected_outcomes' => 'Faster response and clearer operating visibility.',
                'risks' => 'Existing process details need validation.',
                'success_metrics' => ['Reduce enquiry response time'],
                'assumptions' => ['Current spreadsheet data can be exported'],
                'missing_information' => ['Existing accounting software'],
                'owner_follow_up_questions' => ['Which accounting tool is used?'],
                'phases' => [[
                    'title' => 'Business research and discovery',
                    'description' => 'Document current workflows.',
                    'responsible' => 'Operations',
                    'priority' => 'high',
                    'checklist' => [['text' => 'Document enquiry workflow', 'done' => false]],
                    'work_suggestions' => [[
                        'title' => 'Map customer enquiry workflow',
                        'description' => 'Document the current enquiry channels and handoff.',
                        'priority' => 'medium',
                        'acceptance_criteria' => ['All enquiry channels and handoffs are documented.'],
                        'dependencies' => 'Owner interview',
                    ]],
                    'task_links' => [],
                ]],
                'timeline' => [['milestone' => 'Current workflows documented', 'date' => null, 'notes' => '', 'done' => false]],
            ],
        ]);

        $this->postJson('/pm/api/operation/plans/'.$planId.'/apply-ai-draft')
            ->assertOk()->assertJsonPath('applied', true);

        $plan = PmOperationPlan::findOrFail($planId);
        $this->assertSame('Create a consistent digital operating workflow.', $plan->objective);
        foreach ([
            'Preserve this owner-provided note during AI apply.',
            'Success measures:',
            'Reduce enquiry response time',
            'Assumptions to verify:',
            'Current spreadsheet data can be exported',
            'Information still needed:',
            'Existing accounting software',
            'Owner follow-up questions:',
            'Which accounting tool is used?',
        ] as $notePart) {
            $this->assertStringContainsString($notePart, $plan->additional_notes);
        }
        $this->assertSame('Business research and discovery', $plan->proposed_tasks[0]['title']);
        $this->assertSame('Map customer enquiry workflow', $plan->proposed_tasks[0]['work_suggestions'][0]['title']);
        $this->assertDatabaseHas('pm_operation_plan_revisions', [
            'plan_id' => $planId,
            'event' => 'before_ai_apply',
        ]);

        $revision = PmOperationPlanRevision::where('plan_id', $planId)->where('event', 'before_ai_apply')->firstOrFail();
        $this->postJson('/pm/api/operation/plans/'.$planId.'/revisions/'.$revision->id.'/restore')
            ->assertOk()->assertJsonPath('restored', true);

        $restored = PmOperationPlan::findOrFail($planId);
        $this->assertSame('Initial objective', $restored->objective);
        $this->assertSame('Original phase', $restored->proposed_tasks[0]['title']);
    }

    public function test_owner_document_upload_keeps_extracted_text_even_when_r2_returns_an_error(): void
    {
        $this->actingAs(User::factory()->create());
        $planId = $this->postJson('/pm/api/operation/plans', ['title' => 'Owner research'])
            ->assertCreated()->json('plan.id');
        $tokenUrl = $this->postJson('/pm/api/operation/plans/'.$planId.'/discovery/share-link')->assertOk()->json('url');
        $token = basename(parse_url($tokenUrl, PHP_URL_PATH));

        $r2 = $this->mock(R2Client::class);
        $r2->shouldReceive('put')->once()->andThrow(new \RuntimeException('R2 upload failed (403 AccessDenied)'));
        $r2->shouldNotReceive('publicUrl');

        auth()->logout();
        $this->postJson('/pm/api/public/discovery/'.$token.'/documents', [
            'file' => UploadedFile::fake()->createWithContent('workflow.txt', 'Enquiries arrive by phone and email.'),
        ])->assertCreated()
            ->assertJsonPath('document.name', 'workflow.txt')
            ->assertJsonPath('document.url', null)
            ->assertJsonPath('document.storage_note', 'Text was extracted and saved in the discovery record, but the original file could not be stored in Cloudflare R2.');

        $saved = PmOperationDiscovery::where('plan_id', $planId)->firstOrFail();
        $this->assertStringContainsString('Enquiries arrive by phone and email.', $saved->documents[0]['extracted_text']);
    }
}
