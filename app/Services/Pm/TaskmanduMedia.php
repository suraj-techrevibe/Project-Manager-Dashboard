<?php

namespace App\Services\Pm;

/**
 * Turns the file pointers Taskmandu stores into URLs a browser can open.
 *
 * Taskmandu keeps uploaded files as relative paths ("projects/<id>/tasks/<id>/shot.png",
 * sometimes with a leading "/uploads/") and serves them at {api origin}/uploads/{path}.
 * Its own frontend does this conversion before rendering. The dashboard receives the raw
 * path, so an <img src> or link pointing at it resolved against the dashboard's own host
 * and came back as a placeholder / 404.
 *
 * Absolute URLs (for example media the dashboard uploaded to R2) are left untouched.
 */
class TaskmanduMedia
{
    /** Where Taskmandu serves /uploads, or null when no Taskmandu URL is configured. */
    public function base(): ?string
    {
        $override = trim((string) config('services.taskmandu.uploads_url'));
        if ($override !== '') {
            return rtrim($override, '/');
        }

        // Uploads are served from the API host's root, not under the API prefix, so any
        // path on TASKMANDU_BASE_URL (/api/v1, /api, ...) is dropped.
        $parts = parse_url(trim((string) config('services.taskmandu.base_url')));
        if (empty($parts['host'])) {
            return null;
        }

        return ($parts['scheme'] ?? 'https').'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '').'/uploads';
    }

    public function url(?string $value): ?string
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }
        if (preg_match('#^(https?:)?//#i', $value) || preg_match('#^(data|blob):#i', $value)) {
            return $value;
        }

        $base = $this->base();
        if ($base === null) {
            return $value;
        }

        $path = preg_replace('#^/?(uploads/)?#', '', ltrim($value, '/'));

        return $base.'/'.$path;
    }

    /** Adds `url` to every project document and makes every task / sub-task / comment attachment absolute. */
    public function presentProject(?array $project): ?array
    {
        if (! $project) {
            return $project;
        }

        $project['documents'] = array_map(function ($d) {
            $d['url'] = ! empty($d['filePath']) ? $this->url($d['filePath']) : null;

            return $d;
        }, $project['documents'] ?? []);

        if (isset($project['tasks']) && is_array($project['tasks'])) {
            $project['tasks'] = array_map(fn ($t) => $this->presentTask($t), $project['tasks']);
        }

        return $project;
    }

    /** One task as returned by Taskmandu (also used for single-task and live QA payloads). */
    public function presentTask(mixed $task): mixed
    {
        if (! is_array($task)) {
            return $task;
        }

        $task = $this->withAttachments($task);
        foreach (['comments', 'subTasks'] as $key) {
            if (isset($task[$key]) && is_array($task[$key])) {
                $task[$key] = array_map(function ($row) {
                    if (! is_array($row)) {
                        return $row;
                    }
                    $row = $this->withAttachments($row);
                    if (isset($row['comments']) && is_array($row['comments'])) {
                        $row['comments'] = array_map(fn ($c) => is_array($c) ? $this->withAttachments($c) : $c, $row['comments']);
                    }

                    return $row;
                }, $task[$key]);
            }
        }

        return $task;
    }

    private function withAttachments(array $row): array
    {
        if (isset($row['attachments']) && is_array($row['attachments'])) {
            $row['attachments'] = array_map(function ($a) {
                if (is_array($a) && isset($a['url'])) {
                    $a['url'] = $this->url($a['url']) ?? $a['url'];
                }

                return $a;
            }, $row['attachments']);
        }

        return $row;
    }
}
