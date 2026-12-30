<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class PmSystemSpecificationConversion extends Model
{
    protected $table = 'pm_system_specification_conversions';
    protected $guarded = [];

    public function specification(): BelongsTo
    {
        return $this->belongsTo(PmSystemSpecification::class, 'specification_id');
    }

    public function goal(): BelongsTo
    {
        return $this->belongsTo(PmOperationGoal::class, 'goal_id');
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(PmOperationPlan::class, 'plan_id');
    }
}
