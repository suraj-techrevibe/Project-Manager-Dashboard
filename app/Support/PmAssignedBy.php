<?php

namespace App\Support;

use Illuminate\Http\Request;

/** Who a Taskmandu task is "assigned by": the name chosen in the dashboard (X-Pm-Assigned-By), else the signed-in user. */
class PmAssignedBy
{
    public static function name(Request $request, string $fallback = ''): string
    {
        $picked = trim(rawurldecode((string) $request->header('X-Pm-Assigned-By', '')));
        $picked = mb_substr(preg_replace('/\s+/', ' ', $picked) ?? '', 0, 100);

        return $picked !== '' ? $picked : (string) ($request->user()?->name ?? $fallback);
    }
}
