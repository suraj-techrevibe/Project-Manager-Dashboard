<?php

namespace App\Models;

use App\Models\Concerns\ArchivesWhenCompleted;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PmOperationGoal extends Model
{
    use ArchivesWhenCompleted;

    protected $table = 'pm_operation_goals';

    protected $guarded = [];

    protected $casts = [
        'target_date' => 'date:Y-m-d',
        'completed_at' => 'datetime',
        'restored_at' => 'datetime',
        'archived_at' => 'datetime',
        'start_date' => 'date:Y-m-d',
        'budget' => 'array',
    ];

    public function business(): BelongsTo
    {
        return $this->belongsTo(PmBusiness::class, 'business_id');
    }

    public function linkedPlans(): BelongsToMany
    {
        return $this->belongsToMany(PmOperationPlan::class, 'pm_operation_plan_goals', 'goal_id', 'plan_id')->withPivot('is_primary')->withTimestamps();
    }

    public function plans(): HasMany
    {
        return $this->hasMany(PmOperationPlan::class, 'goal_id');
    }
}
