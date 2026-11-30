<?php

namespace Tests\Feature;

use App\Models\PmActionItem;
use App\Models\PmIntake;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmActionListTest extends TestCase
{
    use RefreshDatabase;

    private function make(User $u, array $a = []): PmActionItem
    {
        return PmActionItem::create($a + ['user_id' => $u->id, 'kind' => 'Action', 'title' => 'x', 'source' => 'My Action List', 'priority' => 'Medium', 'status' => 'Open', 'organised_at' => now()]);
    }

    public function test_free_text_capture_lands_in_inbox_and_keeps_original(): void
    {
        $u = User::factory()->create();
        $text = "Boss said check checkout with Ashim\nalso the footer";
        $res = $this->actingAs($u)->postJson('/pm/api/action-items', ['text' => $text])->assertCreated();
        $this->assertSame('Boss said check checkout with Ashim', $res->json('item.title'));
        $this->assertSame($text, $res->json('item.original_text'));
        $this->assertNull($res->json('item.organised_at'));
        $this->assertSame('Note', $res->json('item.kind'));
        $this->assertSame(1, $this->actingAs($u)->getJson('/pm/api/action-items')->json('attention.inbox'));
    }

    public function test_structured_create_still_works_and_is_organised(): void
    {
        $u = User::factory()->create();
        $res = $this->actingAs($u)->postJson('/pm/api/action-items', ['kind' => 'Action', 'title' => 'Do it', 'source' => 'Capture', 'priority' => 'High', 'due_date' => '2026-12-05'])->assertCreated();
        $this->assertNotNull($res->json('item.organised_at'));
    }

    public function test_fixed_sort_order(): void
    {
        $u = User::factory()->create();
        $none = $this->make($u, ['title' => 'none']);
        $inbox = $this->make($u, ['title' => 'inbox', 'kind' => 'Note', 'organised_at' => null]);
        $dated = $this->make($u, ['title' => 'dated', 'due_date' => now()->addDays(3)]);
        $star = $this->make($u, ['title' => 'star', 'starred' => true]);
        $follow = $this->make($u, ['title' => 'follow', 'status' => 'Waiting', 'follow_up_date' => now()]);
        $starLate = $this->make($u, ['title' => 'starlate', 'starred' => true, 'due_date' => now()->subDay()]);
        $done = $this->make($u, ['title' => 'done', 'status' => 'Done', 'starred' => true]);

        $titles = collect($this->actingAs($u)->getJson('/pm/api/action-items')->json('items'))->pluck('title')->all();
        $this->assertSame(['starlate', 'follow', 'star', 'dated', 'inbox', 'none', 'done'], $titles);
    }

    public function test_attention_counts_ignore_other_users_and_finished_items(): void
    {
        $u = User::factory()->create();
        $other = User::factory()->create();
        $this->make($u, ['starred' => true, 'due_date' => now()->subDays(2)]);
        $this->make($u, ['status' => 'Waiting']);
        $old = $this->make($u, ['kind' => 'Note', 'organised_at' => null]);
        $old->forceFill(['created_at' => now()->subDays(3), 'updated_at' => now()->subDays(6)])->saveQuietly();
        $this->make($u, ['status' => 'Done', 'starred' => true, 'due_date' => now()->subDays(2)]);
        $this->make($other, ['starred' => true]);

        $a = $this->actingAs($u)->getJson('/pm/api/action-items')->json('attention');
        $this->assertSame(1, $a['starred']);
        $this->assertSame(1, $a['overdue']);
        $this->assertSame(1, $a['waiting_no_date']);
        $this->assertSame(1, $a['inbox_old']);
        $this->assertSame(1, $a['stale']);
    }

    public function test_follow_up_records_history_and_does_not_close_item(): void
    {
        $u = User::factory()->create();
        $i = $this->make($u, ['status' => 'Waiting', 'waiting_for' => 'Boss']);
        $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/follow-ups", ['body' => 'Asked again', 'follow_up_date' => '2026-12-01'])->assertOk()
            ->assertJsonPath('item.status', 'Waiting')->assertJsonPath('item.follow_up_date', '2026-12-01');
        $ev = $this->actingAs($u)->getJson("/pm/api/action-items/{$i->id}/events")->assertOk()->json('events');
        $this->assertCount(1, $ev);
        $this->assertSame('Asked again', $ev[0]['body']);
        $this->assertNotNull($i->fresh()->last_followed_up_at);
    }

    public function test_organise_and_complete_are_manual(): void
    {
        $u = User::factory()->create();
        $i = $this->make($u, ['kind' => 'Note', 'organised_at' => null]);
        $this->actingAs($u)->patchJson("/pm/api/action-items/{$i->id}", ['kind' => 'Follow-up', 'organised' => true, 'priority' => 'High'])->assertOk();
        $this->assertNotNull($i->fresh()->organised_at);
        $this->assertSame('Open', $i->fresh()->status);
        $this->actingAs($u)->patchJson("/pm/api/action-items/{$i->id}", ['status' => 'Done'])->assertOk();
        $this->assertNotNull($i->fresh()->completed_at);
    }

    public function test_send_to_request_creates_operations_record_and_keeps_note(): void
    {
        $u = User::factory()->create();
        $i = $this->make($u, ['title' => 'Check refund policy', 'original_text' => 'Check refund policy with boss', 'kind' => 'Note', 'organised_at' => null]);
        $res = $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'request'])->assertOk();
        $this->assertSame('request', $res->json('item.sent_to'));
        $this->assertDatabaseHas('pm_intakes', ['id' => $res->json('created_id'), 'kind' => 'request', 'title' => 'Check refund policy', 'description' => 'Check refund policy with boss']);
        $this->assertSame(1, PmActionItem::count());
        $this->assertNotNull($i->fresh()->organised_at);
    }

    public function test_send_to_handoff_target_only_records_it(): void
    {
        $u = User::factory()->create();
        $i = $this->make($u);
        $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'brief'])->assertOk()->assertJsonPath('created_id', null);
        $this->assertSame(0, PmIntake::count());
        $this->assertSame('brief', $i->fresh()->sent_to);
    }

    public function test_cannot_touch_another_users_item(): void
    {
        $u = User::factory()->create();
        $i = $this->make(User::factory()->create());
        $this->actingAs($u)->patchJson("/pm/api/action-items/{$i->id}", ['starred' => true])->assertNotFound();
        $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'qa'])->assertNotFound();
    }

    public function test_send_to_goal_and_qa_create_records_instantly(): void
    {
        $u = User::factory()->create();
        \App\Models\PmBusiness::create(['name' => 'Techmandu', 'slug' => 'techmandu']);
        $i = $this->make($u, ['title' => 'Review checkout', 'business' => 'techmandu', 'priority' => 'High', 'due_date' => '2026-12-10']);
        $g = $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'goal'])->assertOk();
        $this->assertDatabaseHas('pm_operation_goals', ['id' => $g->json('created_id'), 'title' => 'Review checkout', 'priority' => 'high']);
        $this->assertNotNull(\App\Models\PmOperationGoal::find($g->json('created_id'))->business_id);
        $q = $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'qa'])->assertOk();
        $this->assertDatabaseHas('pm_qa_issues', ['id' => $q->json('created_id'), 'title' => 'Review checkout', 'severity' => 'High', 'status' => 'Reported']);
    }

    public function test_task_send_is_recorded_with_reference(): void
    {
        $u = User::factory()->create();
        $i = $this->make($u);
        $this->actingAs($u)->postJson("/pm/api/action-items/{$i->id}/send", ['target' => 'task', 'ref' => 'Website: Fix footer'])->assertOk()->assertJsonPath('item.sent_to', 'task');
        $ev = $this->actingAs($u)->getJson("/pm/api/action-items/{$i->id}/events")->json('events');
        $this->assertSame('Sent to Taskmandu task: Website: Fix footer', $ev[0]['body']);
    }

    public function test_manual_order_is_saved_and_scoped_to_owner(): void
    {
        $u = User::factory()->create();
        $a = $this->make($u, ['title' => 'a']); $b = $this->make($u, ['title' => 'b']); $c = $this->make($u, ['title' => 'c']);
        $other = $this->make(User::factory()->create(), ['title' => 'theirs']);
        $this->actingAs($u)->postJson('/pm/api/action-items/reorder', ['ids' => [$c->id, $a->id, $b->id, $other->id]])->assertOk();
        $this->assertSame([1, 2, 3], [$c->fresh()->sort_order, $a->fresh()->sort_order, $b->fresh()->sort_order]);
        $this->assertNull($other->fresh()->sort_order);
    }
}
