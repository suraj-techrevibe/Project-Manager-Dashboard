<?php

namespace Tests\Feature;

use App\Models\PmCard;
use App\Models\PmWeeklyPlan;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmBudgetTest extends TestCase
{
    use RefreshDatabase;

    private const PROJECT = 'aaaaaaaaaaaaaaaaaaaaaaaa';

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake();
        $this->actingAs(User::factory()->create());
    }

    private function rates(array $rates = null): void
    {
        $this->putJson('/pm/api/budgets/rates', ['working_days' => 20, 'hours_per_day' => 5, 'rates' => $rates ?? [
            ['name' => 'Aarav', 'employee_id' => 'E1', 'monthly_cost' => 20000],
            ['name' => 'Outside Helper', 'employee_id' => null, 'monthly_cost' => 30000],
        ]])->assertOk();
    }

    private function budget(array $over = []): array
    {
        return [
            'project_id' => self::PROJECT, 'project_name' => 'Shop', 'contingency_percent' => 10,
            'lines' => [
                ['person' => 'Aarav', 'employee_id' => 'E1', 'description' => 'Build', 'hours' => 10],
                ['person' => 'outside  helper', 'employee_id' => null, 'description' => 'Review', 'hours' => 2],
            ],
            ...$over,
        ];
    }

    private function week(string $sunday, array $ticket): int
    {
        $friday = date('Y-m-d', strtotime($sunday.' +5 days'));

        return $this->postJson('/pm/api/weekly-plans', ['title' => 'W', 'week_start' => $sunday, 'week_end' => $friday, 'tickets' => [[
            'uid' => 'u-'.$sunday, 'title' => 'Build', 'assignee_employee_id' => 'E1', 'priority' => 'Medium', 'estimate_hours' => 4,
            'project_id' => self::PROJECT, 'project_name' => 'Shop', 'project_confirmed' => true,
            'due_date' => $friday, 'release_now' => true, ...$ticket,
        ]]])->assertCreated()->json('plan.id');
    }

    public function test_estimate_is_priced_from_one_rate_list_and_frozen_on_approval(): void
    {
        $this->rates();
        $id = $this->postJson('/pm/api/budgets', $this->budget())->assertCreated()->assertJsonPath('budget.revision', 1)->json('budget.id');

        // 20000 / 100h = 200 per hour, 30000 / 100h = 300 per hour. (10*200 + 2*300) * 1.1 = 2860; 12h * 1.1 = 13.2h.
        $this->postJson("/pm/api/budgets/{$id}/approve", ['approved_by' => 'The Boss', 'approved_on' => '2026-12-01'])
            ->assertOk()->assertJsonPath('budget.approved_amount', 2860)->assertJsonPath('budget.approved_hours', 13.2)
            ->assertJsonPath('budget.approved_by', 'The Boss');

        // A later salary change does not rewrite what was approved.
        $this->rates([['name' => 'Aarav', 'employee_id' => 'E1', 'monthly_cost' => 90000]]);
        $this->assertEquals(2860, $this->getJson('/pm/api/budgets')->json('budgets.0.approved_amount'));
        Http::assertNothingSent();
    }

    public function test_approval_needs_a_rate_for_everyone_and_a_name(): void
    {
        $this->rates([['name' => 'Aarav', 'employee_id' => 'E1', 'monthly_cost' => 20000]]);
        $id = $this->postJson('/pm/api/budgets', $this->budget())->json('budget.id');

        $this->postJson("/pm/api/budgets/{$id}/approve", ['approved_on' => '2026-12-01'])->assertStatus(422)->assertJsonValidationErrors('approved_by');
        $res = $this->postJson("/pm/api/budgets/{$id}/approve", ['approved_by' => 'The Boss', 'approved_on' => '2026-12-01'])->assertStatus(422);
        $this->assertStringContainsString('outside  helper', $res->json('message'));
    }

    public function test_approved_budget_is_revised_not_edited(): void
    {
        $this->rates();
        $id = $this->postJson('/pm/api/budgets', $this->budget())->json('budget.id');
        $this->postJson('/pm/api/budgets', $this->budget())->assertStatus(409);
        $this->postJson("/pm/api/budgets/{$id}/approve", ['approved_by' => 'The Boss', 'approved_on' => '2026-12-01'])->assertOk();

        $this->patchJson("/pm/api/budgets/{$id}", $this->budget())->assertStatus(422);
        $this->deleteJson("/pm/api/budgets/{$id}")->assertStatus(422);
        $second = $this->postJson('/pm/api/budgets', $this->budget(['contingency_percent' => 0]))->assertCreated()->assertJsonPath('budget.revision', 2)->json('budget.id');
        $this->patchJson("/pm/api/budgets/{$second}", $this->budget(['lines' => []]))->assertOk();
        $this->deleteJson("/pm/api/budgets/{$second}")->assertOk();
    }

    public function test_one_rate_per_person(): void
    {
        $this->putJson('/pm/api/budgets/rates', ['working_days' => 26, 'hours_per_day' => 6, 'rates' => [
            ['name' => 'Aarav', 'monthly_cost' => 1], ['name' => ' aarav ', 'monthly_cost' => 2],
        ]])->assertStatus(422)->assertJsonValidationErrors('rates');
    }

    public function test_weekly_assignments_report_hours_and_cost_against_the_project(): void
    {
        $this->rates();
        $first = $this->week('2026-12-06', []);
        $this->assertEquals(200, PmWeeklyPlan::find($first)->tickets[0]['hourly_rate']);

        $carried = $this->getJson("/pm/api/weekly-plans/{$first}/unfinished")->json('tickets.0.carried_from');
        $this->assertSame('u-2026-12-06', $carried);
        $this->week('2026-12-13', ['carried_from' => $carried, 'estimate_hours' => 6]);
        $this->week('2026-12-20', ['project_id' => null, 'project_name' => null, 'project_confirmed' => false]); // standalone: not counted

        // Submitted weeks keep their saved rate; draft weeks follow the current one.
        $this->postJson("/pm/api/weekly-plans/{$first}/submit")->assertOk();
        $this->rates([['name' => 'Aarav', 'employee_id' => 'E1', 'monthly_cost' => 40000]]);

        $usage = collect($this->getJson('/pm/api/budgets')->json('usage'));
        $this->assertCount(2, $usage);
        $this->assertEquals([200, 400], $usage->pluck('hourly_rate')->all());
        $this->assertSame([null, 'u-2026-12-06'], $usage->pluck('carried_from')->all());
    }

    public function test_cancelled_tasks_do_not_use_the_budget(): void
    {
        $this->rates();
        $plan = PmWeeklyPlan::find($this->week('2026-12-06', []));
        $card = PmCard::create(['external_id' => 'x', 'title' => 'Build', 'status' => 'Cancelled']);
        $tickets = $plan->tickets;
        $tickets[0]['card_id'] = $card->id;
        $plan->update(['tickets' => $tickets]);

        $this->assertSame([], $this->getJson('/pm/api/budgets')->json('usage'));
    }

    public function test_guests_cannot_read_rates(): void
    {
        $this->app['auth']->forgetGuards();
        $this->getJson('/pm/api/budgets')->assertUnauthorized();
    }
}
