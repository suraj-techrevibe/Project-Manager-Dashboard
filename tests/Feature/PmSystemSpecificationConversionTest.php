<?php

namespace Tests\\Feature;

use App\\Models\\PmBusiness;
use App\\Models\\PmSystemSpecification;
use App\\Models\\User;
use Illuminate\\Foundation\\Testing\\RefreshDatabase;
use Illuminate\\Support\\Facades\\Http;
use Tests\\TestCase;

class PmSystemSpecificationConversionTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_system_design_converts_to_a_draft_goal_plan_and_detailed_roadmap_tasks_once(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $business = PmBusiness::create([
            'name' => 'Swornim',
            'slug' => 'swornim',
            'status' => 'active',
        ]);
        $specification = PmSystemSpecification::create([
            'business_id' => $business->id,
            'name' => 'Cleaning CRM',
            'system_type' => 'admin_dashboard',
            'purpose' => 'Manage enquiries, jobs and payments.',
            'structure' => [
                [
                    'title' => 'Bookings',
                    'description' => 'View and manage bookings.',
                    'requirements' => 'Create, update and cancel a booking.',
                ],
            ],
            'references' => [],
            'ideas' => [],
            'discussion_notes' => 'Keep this as the source specification.',
            'created_by' => $user->id,
            'updated_by' => $user->id,
        ]);

        $payload = [
            'goal' => [
                'title' => 'Deliver the Swornim Cleaning CRM',
                'description' => 'Provide one place to manage cleaning operations.',
                'goal_type' => 'business_goal',
                'priority' => 'high',
                'source_notes' => 'Converted from the saved system design.',
            ],
            'plan' => [
                'title' => 'Cleaning CRM V1 implementation',
                'objective' => 'Build the initial usable CRM.',
                'background' => 'Based on the System Planning specification.',
                'proposed_approach' => 'Build core workflows in delivery stages.',
                'expected_outcomes' => 'Staff can manage customer jobs.',
                'risks' => 'Confirm business rules before final assignment.',
                'resource_requirements' => 'Development and QA.',
                'priority' => 'high',
            ],
            'milestones' => [
                [
                    'title' => 'Build booking management',
                    'description' => "Implement the booking list and booking editor.\\n\\nAcceptance criteria:\\n- Staff can create a booking.\\n- Staff can update booking details.\\n- Invalid required fields are rejected.",
                    'success_measure' => 'A staff member can create, edit and view a booking.',
                    'priority' => 'High',
                    'dependencies' => 'Customer records must be available.',
                    'notes' => 'Confirm final booking statuses with the business.',
                    'subtasks' => ['Create booking model and migration', 'Build booking API', 'Build booking form and list'],
                ],
            ],
            'open_questions' => ['Which booking statuses should be available?'],
        ];

        $this->actingAs($user)
            ->postJson('/pm/api/system-specifications/'.$specification->id.'/convert', $payload)
            ->assertCreated()
            ->assertJsonPath('goal.title', 'Deliver the Swornim Cleaning CRM')
            ->assertJsonPath('plan.title', 'Cleaning CRM V1 implementation')
            ->assertJsonPath('milestones_created', 1);

        $goalId = \\App\\Models\\PmSystemSpecificationConversion::query()->value('goal_id');
        $planId = \\App\\Models\\PmSystemSpecificationConversion::query()->value('plan_id');

        $this->assertDatabaseHas('pm_operation_goals', [
            'id' => $goalId,
            'business_id' => $business->id,
            'status' => 'active',
        ]);
        $this->assertDatabaseHas('pm_operation_plans', [
            'id' => $planId,
            'goal_id' => $goalId,
            'status' => 'draft',
        ]);
        $this->assertDatabaseHas('pm_roadmap_items', [
            'plan_id' => $planId,
            'goal_id' => $goalId,
            'title' => 'Build booking management',
            'status' => 'planned',
        ]);
        $item = \\App\\Models\\PmRoadmapItem::query()->where('plan_id', $planId)->firstOrFail();
        $this->assertSame('High', $item->task_details['priority']);
        $this->assertSame('Create booking model and migration', $item->task_details['subtasks'][0]['title']);

        $this->assertSame($business->id, $specification->fresh()->business_id);
        $this->assertDatabaseHas('pm_system_specification_conversions', [
            'specification_id' => $specification->id,
            'goal_id' => $goalId,
            'plan_id' => $planId,
        ]);

        $this->actingAs($user)
            ->postJson('/pm/api/system-specifications/'.$specification->id.'/convert', $payload)
            ->assertStatus(409);

        Http::assertNothingSent();
    }
}
