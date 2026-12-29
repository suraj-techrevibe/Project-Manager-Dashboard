<?php

namespace App\Http\Controllers;

use App\Services\Pm\R2Client;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Throwable;

/**
 * Uploads one media file (image, video, PDF, Office, CSV, text or zip) to Cloudflare R2 and returns the
 * {name, size, url} pointer that is then sent to Taskmandu as a task/sub-task
 * attachment. Nothing is written to Taskmandu here.
 */
class PmMediaController extends Controller
{
    private const TYPES = 'jpg,jpeg,png,gif,webp,heic,svg,mp4,mov,webm,pdf,doc,docx,xls,xlsx,ppt,pptx,csv,txt,zip,html,htm';

    public function __construct(private R2Client $r2) {}

    public function status(): JsonResponse
    {
        return response()->json(['configured' => $this->r2->configured(), 'max_mb' => (int) config('services.r2.max_mb')]);
    }

    public function store(Request $r): JsonResponse
    {
        $maxKb = (int) config('services.r2.max_mb') * 1024;
        $r->validate([
            'file' => ['required', 'file', 'max:'.$maxKb, 'mimes:'.self::TYPES, 'extensions:'.self::TYPES],
        ]);

        if (! $this->r2->configured()) {
            return response()->json(['message' => 'Media storage (Cloudflare R2) is not set up yet — add the R2_* values to .env.'], 503);
        }

        $file = $r->file('file');
        $ext = strtolower($file->getClientOriginalExtension() ?: $file->guessExtension() ?: 'bin');
        $base = Str::slug(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME)) ?: 'file';
        $key = 'pm/'.date('Y/m').'/'.Str::lower(Str::random(12)).'-'.Str::limit($base, 60, '').'.'.$ext;
        $mime = $file->getMimeType() ?: 'application/octet-stream';

        try {
            // HTML is downloaded, never rendered from storage, so its scripts cannot run on our media domain.
            $headers = in_array($ext, ['html', 'htm'], true) ? ['content-disposition' => 'attachment'] : [];
            $this->r2->put($key, (string) file_get_contents($file->getRealPath()), $mime, $headers);
        } catch (Throwable $e) {
            report($e);

            $reason = $e instanceof ConnectionException
                ? 'could not connect to R2, check R2_ACCOUNT_ID (and R2_ENDPOINT if set).'
                : $e->getMessage();

            return response()->json(['message' => "Couldn't upload that file to storage. $reason"], 502);
        }

        return response()->json([
            'name' => mb_substr($file->getClientOriginalName(), 0, 200),
            'size' => $this->human($file->getSize()),
            'url' => $this->r2->publicUrl($key),
            'mime' => $mime,
        ], 201);
    }

    private function human(int $bytes): string
    {
        return $bytes >= 1048576 ? round($bytes / 1048576, 1).' MB' : max(1, (int) round($bytes / 1024)).' KB';
    }
}
