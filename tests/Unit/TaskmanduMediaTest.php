<?php

namespace Tests\Unit;

use App\Services\Pm\TaskmanduMedia;
use Tests\TestCase;

class TaskmanduMediaTest extends TestCase
{
    private function media(string $base = 'https://api.taskmandu.example.com/api/v1', ?string $uploads = null): TaskmanduMedia
    {
        config(['services.taskmandu.base_url' => $base, 'services.taskmandu.uploads_url' => $uploads]);

        return new TaskmanduMedia();
    }

    public function test_relative_paths_become_upload_urls_on_the_api_origin(): void
    {
        $m = $this->media();
        $this->assertSame('https://api.taskmandu.example.com/uploads/projects/p1/tasks/t1/shot.png', $m->url('projects/p1/tasks/t1/shot.png'));
        $this->assertSame('https://api.taskmandu.example.com/uploads/projects/p1/tasks/t1/shot.png', $m->url('/uploads/projects/p1/tasks/t1/shot.png'));
        $this->assertSame('https://api.taskmandu.example.com/uploads/a.png', $m->url('uploads/a.png'));
    }

    public function test_any_api_path_prefix_is_dropped_not_just_api_v1(): void
    {
        $this->assertSame('https://t.example.com/uploads/a.png', $this->media('https://t.example.com/api')->url('a.png'));
        $this->assertSame('http://localhost:5010/uploads/a.png', $this->media('http://localhost:5010/api/v1/')->url('a.png'));
    }

    public function test_absolute_and_inline_urls_are_left_alone(): void
    {
        $m = $this->media();
        $this->assertSame('https://cdn.example.com/pm/x.png', $m->url('https://cdn.example.com/pm/x.png'));
        $this->assertSame('data:image/png;base64,AAA', $m->url('data:image/png;base64,AAA'));
        $this->assertNull($m->url(''));
        $this->assertNull($m->url(null));
    }

    public function test_uploads_url_override_wins(): void
    {
        $this->assertSame('https://files.example.com/u/a.png', $this->media(uploads: 'https://files.example.com/u/')->url('a.png'));
    }

    public function test_project_documents_tasks_subtasks_and_comments_are_resolved(): void
    {
        $p = $this->media()->presentProject([
            'documents' => [['name' => 'a', 'filePath' => 'projects/p1/documents/a.pdf'], ['name' => 'b']],
            'tasks' => [[
                'attachments' => [['name' => 's', 'url' => 'projects/p1/tasks/t1/s.png']],
                'comments' => [['text' => 'hi', 'attachments' => [['name' => 'c', 'url' => 'projects/p1/tasks/t1/comments/c.png']]]],
                'subTasks' => [[
                    'attachments' => [['name' => 'x', 'url' => '/uploads/projects/p1/tasks/t1/x.png']],
                    'comments' => [['attachments' => [['name' => 'y', 'url' => 'https://cdn.example.com/y.png']]]],
                ]],
            ]],
        ]);

        $base = 'https://api.taskmandu.example.com/uploads/';
        $this->assertSame($base.'projects/p1/documents/a.pdf', $p['documents'][0]['url']);
        $this->assertNull($p['documents'][1]['url']);
        $t = $p['tasks'][0];
        $this->assertSame($base.'projects/p1/tasks/t1/s.png', $t['attachments'][0]['url']);
        $this->assertSame($base.'projects/p1/tasks/t1/comments/c.png', $t['comments'][0]['attachments'][0]['url']);
        $this->assertSame($base.'projects/p1/tasks/t1/x.png', $t['subTasks'][0]['attachments'][0]['url']);
        $this->assertSame('https://cdn.example.com/y.png', $t['subTasks'][0]['comments'][0]['attachments'][0]['url']);
    }
}
