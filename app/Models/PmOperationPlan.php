<?php

namespace App\Models;

use App\Models\Concerns\ArchivesWhenCompleted;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PmOperationPlan extends Model
{
    use ArchivesWhenCompleted;

    protected $table = 'pm_operation_plans';

    protected $guarded = [];

    protected $casts = [
        'proposed_tasks' => 'array',
        'timeline' => 'array',
        'start_date' => 'date:Y-m-d',
        'target_date' => 'date:Y-m-d',
        'completed_at' => 'datetime',
        'restored_at' => 'datetime',
        'submitted_at' => 'datetime',
        'reviewed_at' => 'datetime',
        'archived_at' => 'datetime',
    ];

    public function business(): BelongsTo
    {
        return $this->belongsTo(PmBusiness::class, 'business_id');
    }

    public function goal(): BelongsTo
    {
        return $this->belongsTo(PmOperationGoal::class, 'goal_id');
    }

    public function roadmapItems(): HasMany
    {
        return $this->hasMany(PmRoadmapItem::class, 'plan_id');
    }

    public function linkedGoals(): BelongsToMany
    {
        return $this->belongsToMany(PmOperationGoal::class, 'pm_operation_plan_goals', 'plan_id', 'goal_id')->withPivot('is_primary')->withTimestamps();
    }

    public function revisions(): HasMany
    {
        return $this->hasMany(PmOperationPlanRevision::class, 'plan_id')->orderByDesc('revision_number');
    }
}
