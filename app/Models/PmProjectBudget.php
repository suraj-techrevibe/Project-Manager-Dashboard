<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmProjectBudget extends Model
{
    protected $guarded = [];

    protected $casts = [
        'revision' => 'integer',
        'start_date' => 'date:Y-m-d',
        'target_date' => 'date:Y-m-d',
        'approved_on' => 'date:Y-m-d',
        'contingency_percent' => 'float',
        'approved_hours' => 'float',
        'approved_amount' => 'float',
        'lines' => 'array',
    ];
}
