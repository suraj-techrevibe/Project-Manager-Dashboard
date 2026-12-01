<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmCostRate extends Model
{
    protected $guarded = [];

    protected $casts = ['monthly_cost' => 'float'];
}
