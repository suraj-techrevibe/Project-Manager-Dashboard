<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmPlanWorkspace extends Model
{
    protected $guarded = [];

    protected $casts = ['data' => 'array', 'revision' => 'integer'];

    /** The empty workspace a new install starts with. */
    public static function blank(): array
    {
        return [
            'nid' => 1,
            'margin' => 10,
            'uplan' => null,
            'sizes' => ['Quick' => 0.5, 'Small' => 2, 'Medium' => 4, 'Large' => 8, 'Extra large' => 16],
            'addon' => ['Planning' => 5, 'Requirements' => 10, 'Test' => 10, 'QA' => 15, 'Rework' => 10],
            'staff' => [],
            'exp' => [],
            'projects' => [],
            'tasks' => [],
            'requests' => [],
            'plans' => [],
        ];
    }

    public static function current(): self
    {
        return self::query()->first() ?? self::create(['data' => self::blank(), 'revision' => 1]);
    }
}
