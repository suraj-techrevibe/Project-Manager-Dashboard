<?php

namespace Tests\Feature;

use App\Models\PmActionItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmActionArchiveDoneTest extends TestCase
{
    use RefreshDatabase;

    public function test_archive_done_moves_only_my_finished_items(): void
    {
        $me = User::factory()->create();
        $other = User::factory()->create();
        $mk = fn ($u, $t, $s) => PmActionItem::create(['user_id' => $u->id, 'title' => $t, 'status' => $s, 'kind' => 'Action', 'priority' => 'Medium']);
        $mk($me, 'a', 'Done'); $mk($me, 'b', 'Open'); $mk($other, 'c', 'Done');

        $this->actingAs($me)->postJson('/pm/api/action-items/archive-done')->assertOk()->assertJson(['archived' => 1]);

        $this->assertSame(['Archived', 'Open'], PmActionItem::where('user_id', $me->id)->orderBy('title')->pluck('status')->all());
        $this->assertSame('Done', PmActionItem::where('user_id', $other->id)->value('status'));
    }
}
