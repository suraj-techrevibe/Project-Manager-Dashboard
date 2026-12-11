<?php

namespace App\Http\Controllers;

use App\Services\Pm\CheckinService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Read-only briefing. Nothing here writes to Taskmandu. */
class PmCheckinController extends Controller
{
    public function show(Request $request, CheckinService $service): JsonResponse
    {
        return response()->json($service->payload((int) $request->user()->id));
    }
}
