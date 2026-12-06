<?php

namespace App\Http\Controllers;

use App\Services\Pm\TeamCalendarService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Leave, public holidays and company events from Taskmandu, so the PM knows who is away before assigning work. */
class PmTeamCalendarController extends Controller
{
    public function show(Request $request, TeamCalendarService $calendar): JsonResponse
    {
        $data = $request->validate([
            'from' => 'required|date_format:Y-m-d',
            'to' => 'required|date_format:Y-m-d|after_or_equal:from',
            'fresh' => 'nullable|boolean',
        ]);
        abort_if(\Carbon\CarbonImmutable::parse($data['from'])->diffInDays($data['to']) > 120, 422, 'Choose a window of 120 days or less.');

        return response()->json($calendar->range($data['from'], $data['to'], (bool) ($data['fresh'] ?? false)));
    }
}
