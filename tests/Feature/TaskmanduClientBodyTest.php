<?php

namespace Tests\Feature;

use App\Services\Pm\TaskmanduClient;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class TaskmanduClientBodyTest extends TestCase
{
    public function test_empty_post_body_is_sent_as_a_json_object(): void
    {
        config(['services.taskmandu.base_url' => 'https://tm.test', 'services.taskmandu.email' => 'a@b.c', 'services.taskmandu.password' => 'x']);
        Http::fake([
            '*/auth/login' => Http::response(['data' => ['tokens' => ['accessToken' => 't']]]),
            '*' => Http::response(['data' => []]),
        ]);

        app(TaskmanduClient::class)->post('/x/submit-review', []);

        Http::assertSent(fn ($request) => str_ends_with($request->url(), '/x/submit-review') && $request->body() === '{}');
    }
}
