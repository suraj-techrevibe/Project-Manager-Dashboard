<?php

namespace App\Services\Pm;

use Illuminate\Support\Facades\Http;

class GitHubService
{
    public function configured(): bool
    {
        return (bool) config('services.github.token');
    }

    /**
     * Open PRs with their combined check status, for the "is my team's work
     * actually done" report. $slug is "owner/repo".
     */
    public function openPullRequests(string $slug): array
    {
        $prs = $this->get("/repos/{$slug}/pulls", ['state' => 'open', 'per_page' => 20]);

        return collect($prs)->map(function ($pr) use ($slug) {
            $checks = $this->get("/repos/{$slug}/commits/{$pr['head']['sha']}/status");

            return [
                'number' => $pr['number'],
                'title' => $pr['title'],
                'author' => $pr['user']['login'] ?? null,
                'branch' => $pr['head']['ref'],
                'base' => $pr['base']['ref'],
                'draft' => $pr['draft'] ?? false,
                'mergeable_state' => $pr['mergeable_state'] ?? null,
                'checks_state' => $checks['state'] ?? 'unknown', // success | failure | pending | unknown
                'review_comments' => $pr['review_comments'] ?? 0,
                'updated_at' => $pr['updated_at'],
                'url' => $pr['html_url'],
            ];
        })->all();
    }

    /**
     * Create or update one file through the Contents API (one commit). $slug is "owner/repo".
     * Needs a token with Contents: read & write. Omit $branch to commit to the repo's default branch.
     */
    public function putFile(string $slug, string $path, string $content, string $message, ?string $branch = null): array
    {
        $url = "https://api.github.com/repos/{$slug}/contents/".ltrim($path, '/');
        $http = Http::withToken(config('services.github.token'))
            ->withHeaders(['Accept' => 'application/vnd.github+json', 'X-GitHub-Api-Version' => '2022-11-28'])
            ->timeout(20);

        $existing = $http->get($url, array_filter(['ref' => $branch]));

        $body = array_filter([
            'message' => $message,
            'content' => base64_encode($content),
            'branch' => $branch,
            'sha' => $existing->ok() ? $existing->json('sha') : null,
        ]);

        $res = $http->put($url, $body);
        if ($res->failed()) {
            throw new \RuntimeException($res->json('message') ?: 'GitHub rejected the commit.');
        }

        return ['url' => $res->json('content.html_url'), 'commit' => $res->json('commit.html_url')];
    }

    private function get(string $path, array $query = []): array
    {
        return Http::withToken(config('services.github.token'))
            ->acceptJson()
            ->timeout(20)
            ->retry(2, 400)
            ->get("https://api.github.com{$path}", $query)
            ->throw()
            ->json();
    }
}
