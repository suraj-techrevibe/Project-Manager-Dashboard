<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmProjectPlan extends Model
{
    protected $guarded = [];

    protected $casts = [
        'start_date' => 'date:Y-m-d',
        'target_date' => 'date:Y-m-d',
        'work_items' => 'array',
        'rates' => 'array',
        'contingency_percent' => 'float',
        'submitted_at' => 'datetime',
        'approved_at' => 'datetime',
    ];
}
