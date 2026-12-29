<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PmRoadmapItem extends Model
{
    protected $guarded = [];

    protected $casts = [
        'sequence' => 'integer',
        'start_date' => 'date',
        'target_date' => 'date',
        'task_details' => 'array',
    ];

    public function plan(): BelongsTo
    {
        return $this->belongsTo(PmOperationPlan::class, 'plan_id');
    }

    public function goal(): BelongsTo
    {
        return $this->belongsTo(PmOperationGoal::class, 'goal_id');
    }

    public function taskCard(): BelongsTo
    {
        return $this->belongsTo(PmCard::class, 'task_card_id');
    }
}
