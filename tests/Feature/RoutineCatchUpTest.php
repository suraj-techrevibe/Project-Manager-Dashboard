<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RoutineCatchUpTest extends TestCase
{
    use RefreshDatabase;

    public function test_routine_is_saved_per_user_and_returned_with_history(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', [
            'ticks' => ['sync' => true, 'priorities' => true, 'Not A Valid Id!' => true],
            'priorities' => ['Launch QA', 'Review vendor payout'],
        ])->assertOk()
            ->assertJsonPath('day.ticks.sync', true)
            ->assertJsonMissingPath('day.ticks.Not A Valid Id!')
            ->assertJsonPath('day.priorities.0', 'Launch QA');

        $this->actingAs($user)->getJson('/pm/api/routine')
            ->assertOk()
            ->assertJsonPath('day.ticks.sync', true)
            ->assertJsonPath('day.priorities.1', 'Review vendor payout');
    }

    public function test_catch_up_rejects_today_and_invalid_dates(): void
    {
        $user = User::factory()->create();

        $today = now(config('pm.routine.timezone', 'Australia/Sydney'))->toDateString();
        $this->actingAs($user)->postJson('/pm/api/routine/'.$today.'/catch-up', [
            'ticks' => ['sync' => true],
        ])->assertStatus(422);

        $this->actingAs($user)->postJson('/pm/api/routine/not-a-date/catch-up', [
            'ticks' => ['sync' => true],
        ])->assertStatus(404);
    }

    public function test_day_off_can_be_undone_without_losing_saved_progress(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', [
            'ticks' => ['sync' => true],
            'priorities' => ['Review launch tasks'],
            'skipped' => true,
        ])->assertOk()->assertJsonPath('day.skipped', true);

        $this->actingAs($user)->putJson('/pm/api/routine', ['skipped' => false])
            ->assertOk()
            ->assertJsonPath('day.skipped', false)
            ->assertJsonPath('day.ticks.sync', true)
            ->assertJsonPath('day.priorities.0', 'Review launch tasks');
    }

    private function day(int $back = 0): string
    {
        return now(config('pm.routine.timezone', 'Australia/Sydney'))->subDays($back)->toDateString();
    }

    public function test_every_checklist_item_is_kept_after_reload(): void
    {
        $user = User::factory()->create();

        // Ids the old fixed list did not know, which used to be thrown away.
        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s1_sync' => true, 's4_send' => true, 'mode_short' => true]])
            ->assertOk();

        $this->actingAs($user)->getJson('/pm/api/routine')->assertOk()
            ->assertJsonPath('day.ticks.s1_sync', true)
            ->assertJsonPath('day.ticks.s4_send', true)
            ->assertJsonPath('day.ticks.mode_short', true)
            ->assertJsonPath('user', $user->id);
    }

    public function test_changes_merge_so_one_view_does_not_wipe_another(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s1_sync' => true]])->assertOk();
        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s2_done' => true]])->assertOk()
            ->assertJsonPath('day.ticks.s1_sync', true);
        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s1_sync' => false]])->assertOk()
            ->assertJsonPath('day.ticks.s1_sync', false)
            ->assertJsonPath('day.ticks.s2_done', true);

        $this->assertDatabaseCount('pm_routine_days', 1);
    }

    public function test_day_is_complete_when_the_items_the_page_lists_are_ticked(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s1_sync' => true], 'required' => ['s1_sync', 's2_done']])
            ->assertOk()->assertJsonPath('day.complete', false)->assertJsonPath('day.missed.0', 's2_done');
        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s2_done' => true], 'required' => ['s1_sync', 's2_done']])
            ->assertOk()->assertJsonPath('day.complete', true);
        $this->actingAs($user)->getJson('/pm/api/routine')->assertOk()->assertJsonPath('streak', 1);
    }

    public function test_strategy_plan_ticks_carry_to_later_days_until_unticked(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', [
            'day' => $this->day(3), 'changes' => ['plan_a_new' => true, 's1_sync' => true],
        ])->assertOk();

        // Today keeps the plan tick but not the daily one.
        $this->actingAs($user)->getJson('/pm/api/routine')->assertOk()
            ->assertJsonPath('day.ticks.plan_a_new', true)
            ->assertJsonMissingPath('day.ticks.s1_sync');
        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['s1_needs' => true]])->assertOk()
            ->assertJsonPath('day.ticks.plan_a_new', true);

        $this->actingAs($user)->putJson('/pm/api/routine', ['changes' => ['plan_a_new' => false]])->assertOk();
        $this->actingAs($user)->getJson('/pm/api/routine')->assertOk()->assertJsonPath('day.ticks.plan_a_new', false);
    }

    public function test_late_ticks_are_saved_to_their_own_day_only_within_a_week(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/pm/api/routine', ['day' => $this->day(1), 'changes' => ['s14_top3' => true]])
            ->assertOk()->assertJsonPath('day.day', $this->day(1));
        $this->actingAs($user)->getJson('/pm/api/routine')->assertOk()->assertJsonMissingPath('day.ticks.s14_top3');

        $this->actingAs($user)->putJson('/pm/api/routine', ['day' => $this->day(30), 'changes' => ['s1_sync' => true]])->assertStatus(422);
        $this->actingAs($user)->putJson('/pm/api/routine', ['day' => $this->day(-1), 'changes' => ['s1_sync' => true]])->assertStatus(422);
    }

    public function test_catch_up_completes_a_past_day_and_keeps_its_list(): void
    {
        $user = User::factory()->create();
        $past = $this->day(1);

        $this->actingAs($user)->putJson('/pm/api/routine', ['day' => $past, 'changes' => ['s1_sync' => true], 'required' => ['s1_sync', 's4_send']])->assertOk();
        $this->actingAs($user)->postJson('/pm/api/routine/'.$past.'/catch-up', ['ticks' => ['s4_send' => true]])
            ->assertOk()->assertJsonPath('day.complete', true)->assertJsonPath('day.ticks.s1_sync', true);
    }

    public function test_one_users_ticks_are_not_shown_to_another(): void
    {
        [$first, $second] = User::factory()->count(2)->create();

        $this->actingAs($first)->putJson('/pm/api/routine', ['changes' => ['s1_sync' => true, 'plan_a_new' => true]])->assertOk();
        $this->actingAs($second)->getJson('/pm/api/routine')->assertOk()
            ->assertJsonMissingPath('day.ticks.s1_sync')
            ->assertJsonMissingPath('day.ticks.plan_a_new');
    }
}
