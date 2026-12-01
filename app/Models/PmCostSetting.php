<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmCostSetting extends Model
{
    protected $guarded = [];

    protected $casts = ['working_days' => 'integer', 'hours_per_day' => 'float', 'weekly_hours' => 'float'];
}
