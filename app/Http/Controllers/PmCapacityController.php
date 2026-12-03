<?php

namespace App\Http\Controllers;

use App\Services\Pm\CapacityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Capacity per person for a window. The only endpoint the screens ask for free hours. */
class PmCapacityController extends Controller
{
    /**
     * Optional body: from, to (default: this working week), people (who to include, with weekly/util),
     * doc ({staff, plans, tasks}: the unsaved working copy, so edits show up before they are saved).
     */
    public function show(Request $request, CapacityService $capacity): JsonResponse
    {
        $data = $request->validate([
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
            'people' => 'nullable|array|max:400',
            'people.*.id' => 'required|string|max:80',
            'people.*.name' => 'required|string|max:200',
            'people.*.weekly' => 'nullable|numeric|min:0|max:168',
            'people.*.util' => 'nullable|numeric|min:0|max:100',
            'doc' => 'nullable|array',
            'doc.staff' => 'nullable|array|max:400',
            'doc.plans' => 'nullable|array|max:500',
            'doc.tasks' => 'nullable|array|max:3000',
        ]);
        [$from, $to] = isset($data['from'], $data['to']) ? [$data['from'], $data['to']] : $capacity->week();
        // The validator keeps only declared keys; read the nested document untouched.
        $doc = $request->input('doc');

        return response()->json($capacity->forWindow($from, $to, $data['people'] ?? [], is_array($doc) ? $doc : null));
    }
}
