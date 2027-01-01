<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PmPromptTest extends TestCase
{
    use RefreshDatabase;

    public function test_prompts_can_be_added_edited_and_removed(): void
    {
        $this->actingAs(User::factory()->create());
        $id = $this->postJson('/pm/api/operation/prompts', ['title' => 'Mine', 'body' => 'one'])->assertCreated()->json('prompt.id');
        $this->patchJson("/pm/api/operation/prompts/{$id}", ['title' => 'Mine', 'body' => 'two'])->assertOk();
        $this->getJson('/pm/api/operation/prompts')->assertJsonPath('prompts.0.body', 'two');
        $this->deleteJson("/pm/api/operation/prompts/{$id}")->assertOk();
        $this->getJson('/pm/api/operation/prompts')->assertJsonCount(0, 'prompts');
        $this->postJson('/pm/api/operation/prompts', ['title' => '', 'body' => ''])->assertStatus(422);
    }

    public function test_the_built_in_prompt_has_one_saved_copy(): void
    {
        $this->actingAs(User::factory()->create());
        foreach (['first', 'second'] as $body) $this->postJson('/pm/api/operation/prompts', ['key' => 'goals', 'title' => 'Goals & plans', 'body' => $body])->assertCreated();
        $this->getJson('/pm/api/operation/prompts')->assertJsonCount(1, 'prompts')->assertJsonPath('prompts.0.body', 'second');
    }
}
