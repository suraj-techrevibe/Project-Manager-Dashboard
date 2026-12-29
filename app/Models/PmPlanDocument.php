<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A goals + plan + system-design document (PLAN.md) that can be committed to GitHub. */
class PmPlanDocument extends Model
{
    protected $table = 'pm_plan_documents';
    protected $guarded = [];

    protected $casts = [
        'meta' => 'array',
        'sections' => 'array',
    ];

    public function business(): BelongsTo
    {
        return $this->belongsTo(PmBusiness::class, 'business_id');
    }
}
