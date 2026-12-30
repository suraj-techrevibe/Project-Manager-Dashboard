<?php

namespace Tests\Feature;

use App\Models\PmOperationGoal;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmGoalBudgetTest extends TestCase
{
    use RefreshDatabase;

    private const BUDGET = ['price' => 550, 'gst_included' => true, 'margin_pct' => 40, 'other_costs' => 60, 'npr_per_aud' => 97.4];

    public function test_a_goal_keeps_its_budget_through_partial_updates_and_can_drop_it(): void
    {
        $this->actingAs(User::factory()->create());

        $id = $this->postJson('/pm/api/operation/goals', ['title' => 'Deliver CRM', 'goal_type' => 'business_goal', 'priority' => 'high', 'budget' => self::BUDGET])
            ->assertCreated()->assertJsonPath('goal.budget.price', 550)->json('goal.id');

        $this->patchJson("/pm/api/operation/goals/{$id}", ['title' => 'Deliver the CRM'])->assertOk()->assertJsonPath('goal.budget.margin_pct', 40);
        $this->patchJson("/pm/api/operation/goals/{$id}", ['title' => 'Deliver the CRM', 'budget' => null])->assertOk()->assertJsonPath('goal.budget', null);
        $this->assertNull(PmOperationGoal::findOrFail($id)->budget);
    }

    public function test_a_budget_needs_a_margin_and_an_exchange_rate(): void
    {
        $this->actingAs(User::factory()->create());

        $this->postJson('/pm/api/operation/goals', ['title' => 'CRM', 'budget' => ['price' => 550, 'gst_included' => true]])
            ->assertJsonValidationErrors(['budget.margin_pct', 'budget.npr_per_aud']);
    }
}
