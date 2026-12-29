<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PmMediaTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::factory()->create());
    }

    private function r2(): void
    {
        config(['services.r2' => [
            'account_id' => 'acc', 'access_key_id' => 'AKID', 'secret_access_key' => 'secret',
            'bucket' => 'media', 'public_url' => 'https://cdn.example.com', 'endpoint' => null, 'max_mb' => 10,
        ]]);
    }

    public function test_upload_goes_to_r2_signed_and_returns_pointer(): void
    {
        $this->r2();
        Http::fake(['*' => Http::response('', 200)]);

        $res = $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->image('Login Bug.png', 40, 40)])
            ->assertCreated()
            ->assertJsonPath('name', 'Login Bug.png');

        $this->assertStringStartsWith('https://cdn.example.com/pm/', $res->json('url'));
        $this->assertStringEndsWith('.png', $res->json('url'));

        Http::assertSent(function (Request $r) {
            return $r->method() === 'PUT'
                && str_starts_with($r->url(), 'https://acc.r2.cloudflarestorage.com/media/pm/')
                && str_starts_with(($r->header('authorization')[0] ?? ''), 'AWS4-HMAC-SHA256 Credential=AKID/')
                && str_contains(($r->header('authorization')[0] ?? ''), '/auto/s3/aws4_request')
                && count($r->header('Content-Type')) === 1 && $r->header('x-amz-content-sha256') !== [];
        });
    }

    public function test_office_and_text_files_upload_and_count_as_attachments(): void
    {
        $this->r2();
        Http::fake(['*' => Http::response('', 200)]);

        foreach (['plan.docx', 'costs.xlsx', 'notes.txt'] as $name) {
            $url = $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->create($name, 5)])->assertCreated()->json('url');
            $this->assertSame($url, \App\Support\PmMedia::in("[{$name}]({$url})")[0]['url']);
        }

        $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->create('page.php', 5, 'text/plain')])->assertStatus(422);

        $url = $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->createWithContent('widget.html', '<!doctype html><html><body>Hi</body></html>')])->assertCreated()->json('url');
        $this->assertSame($url, \App\Support\PmMedia::in("[widget.html]({$url})")[0]['url']);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '.html') && ($r->header('content-disposition')[0] ?? '') === 'attachment');
    }

    public function test_storage_failure_says_which_setting_to_fix(): void
    {
        $this->r2();
        Http::fake(['*' => Http::response('<Error><Code>SignatureDoesNotMatch</Code></Error>', 403)]);

        $res = $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->image('a.png')])->assertStatus(502);
        $this->assertStringContainsString('R2_SECRET_ACCESS_KEY', $res->json('message'));
    }

    public function test_full_s3_url_pasted_as_account_id_still_works(): void
    {
        $this->r2();
        config(['services.r2.account_id' => ' https://acc.r2.cloudflarestorage.com/media ', 'services.r2.bucket' => 'media ']);
        Http::fake(['*' => Http::response('', 200)]);

        $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->image('a.png')])->assertCreated();
        Http::assertSent(fn (Request $r) => str_starts_with($r->url(), 'https://acc.r2.cloudflarestorage.com/media/pm/'));
    }

    public function test_not_configured_is_a_clear_503_and_bad_types_rejected(): void
    {
        config(['services.r2.bucket' => null]);
        $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->image('a.png')])->assertStatus(503);

        $this->r2();
        $this->postJson('/pm/api/media', ['file' => UploadedFile::fake()->create('x.exe', 10)])->assertStatus(422);
        $this->getJson('/pm/api/media/status')->assertOk()->assertJsonPath('configured', true);
    }

    public function test_signature_matches_known_sigv4_derivation(): void
    {
        $this->r2();
        $c = new \App\Services\Pm\R2Client;
        $h = $c->sign('PUT', 'acc.r2.cloudflarestorage.com', '/media/pm/a.png', 'abc', ['content-type' => 'image/png'], '20261205T101500Z');

        // Recompute independently.
        $canon = "PUT\n/media/pm/a.png\n\ncontent-type:image/png\nhost:acc.r2.cloudflarestorage.com\nx-amz-content-sha256:".hash('sha256', 'abc')."\nx-amz-date:20261205T101500Z\n\ncontent-type;host;x-amz-content-sha256;x-amz-date\n".hash('sha256', 'abc');
        $sts = "AWS4-HMAC-SHA256\n20261205T101500Z\n20261205/auto/s3/aws4_request\n".hash('sha256', $canon);
        $k = hash_hmac('sha256', 'aws4_request', hash_hmac('sha256', 's3', hash_hmac('sha256', 'auto', hash_hmac('sha256', '20261205', 'AWS4secret', true), true), true), true);
        $this->assertStringContainsString('Signature='.hash_hmac('sha256', $sts, $k), $h['authorization']);
    }

    public function test_task_attachments_are_passed_to_taskmandu(): void
    {
        config(['services.taskmandu.base_url' => 'https://tm.test/api/v1', 'services.taskmandu.email' => 'a', 'services.taskmandu.password' => 'b']);
        \Illuminate\Support\Facades\Cache::put('taskmandu:access_token', 't', 600);
        Http::fake(['*' => Http::response(['data' => ['_id' => 'x']], 201)]);

        $this->postJson('/pm/api/projects/aaaaaaaaaaaaaaaaaaaaaaaa/tasks', [
            'title' => 'T', 'dueDate' => '2026-12-10',
            'attachments' => [['name' => 'a.png', 'size' => '3 KB', 'url' => 'https://cdn.example.com/pm/a.png']],
        ]);

        Http::assertSent(fn (Request $r) => str_contains($r->url(), '/tasks') && ($r['attachments'][0]['url'] ?? null) === 'https://cdn.example.com/pm/a.png');
    }

    public function test_brief_push_sends_a_plain_image_url_in_description_without_attachments(): void
    {
        config(['services.taskmandu.base_url' => 'https://tm.test/api/v1', 'services.taskmandu.email' => 'a', 'services.taskmandu.password' => 'b']);
        \Illuminate\Support\Facades\Cache::put('taskmandu:access_token', 't', 600);
        $project = str_repeat('c', 24);
        $url = 'https://cdn.example.com/pm/bug.png';
        Http::fake([
            '*/employees*' => Http::response(['data' => [['_id' => 'm1', 'employeeId' => 'E1', 'firstName' => 'Ash', 'lastName' => 'Im']], 'pagination' => ['totalPages' => 1]], 200),
            '*/projects/*/tasks' => Http::response(['data' => ['_id' => $project, 'name' => 'Shop', 'tasks' => [['_id' => 't1', 'title' => 'Fix login', 'description' => $url]]]], 201),
            '*' => Http::response(['data' => []], 200),
        ]);
        $ticket = ['tickets' => [[
            'title' => 'Fix login',
            'description' => "Screenshot: ![bug.png]\\([{$url}]({$url}))",
            'assignee_employee_id' => 'E1',
            'due_date' => '2026-12-12',
            'project_id' => $project,
            'project_confirmed' => true,
            // Older clients may still send this field; it must not be forwarded to Taskmandu.
            'attachments' => [['name' => 'bug.png', 'size' => '3 KB', 'url' => $url]],
        ]]];

        $this->postJson('/pm/api/brief/push', $ticket)->assertOk();

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), "/projects/{$project}/tasks")
            && ($r['description'] ?? null) === "Screenshot: {$url}"
            && ! array_key_exists('attachments', $r->data()));
    }
    public function test_pasted_image_links_in_project_task_updates_are_sent_as_attachments(): void
    {
        config(['services.taskmandu.base_url' => 'https://tm.test/api/v1', 'services.taskmandu.email' => 'a', 'services.taskmandu.password' => 'b']);
        \Illuminate\Support\Facades\Cache::put('taskmandu:access_token', 't', 600);
        Http::fake(['*' => Http::response(['data' => ['_id' => 'task-1']], 200)]);

        $project = str_repeat('a', 24);
        $task = str_repeat('b', 24);
        $url = 'https://cdn.example.com/pm/login-bug.png';

        $this->patchJson("/pm/api/projects/{$project}/tasks/{$task}", [
            'description' => "Please fix this: ![Login bug]({$url})",
        ])->assertOk();

        Http::assertSent(fn (Request $r) => $r->method() === 'PATCH'
            && str_ends_with($r->url(), "/projects/{$project}/tasks/{$task}")
            && ($r['attachments'][0]['url'] ?? null) === $url
            && str_contains((string) ($r['description'] ?? ''), $url));
    }


    public function test_plain_urls_replaces_normal_and_escaped_nested_image_markdown(): void
    {
        $url = 'https://cdn.example.com/pm/shot.png';
        $this->assertSame(
            "Screenshot: {$url}\nOther: {$url}",
            \App\Support\PmMedia::plainUrls("Screenshot: ![shot.png]({$url})\nOther: ![shot.png]\\([{$url}]({$url}))")
        );
    }

    public function test_pasted_image_links_in_a_description_become_attachments_without_duplicates(): void
    {
        $text = "See ![shot](https://cdn.example.com/pm/a.png)\nand [spec](https://cdn.example.com/pm/s.pdf) and ![shot](https://cdn.example.com/pm/a.png)";
        $found = \App\Support\PmMedia::in($text);

        $this->assertSame(['https://cdn.example.com/pm/a.png', 'https://cdn.example.com/pm/s.pdf'], array_column($found, 'url'));

        $extra = \App\Support\PmMedia::into(['attachments' => [['name' => 'old', 'size' => '', 'url' => 'https://cdn.example.com/pm/a.png']]], $text);
        $this->assertCount(2, $extra['attachments']);
        $this->assertSame('old', $extra['attachments'][0]['name']);
        $this->assertSame([], \App\Support\PmMedia::into([], 'no media here'));
    }
}
