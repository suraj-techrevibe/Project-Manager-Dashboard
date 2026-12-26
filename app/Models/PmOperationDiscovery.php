<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PmOperationDiscovery extends Model
{
    protected $table = 'pm_operation_discoveries';

    protected $guarded = [];

    protected $casts = [
        'answers' => 'array',
        'documents' => 'array',
        'ai_draft' => 'array',
        'invite_expires_at' => 'datetime',
        'ai_generated_at' => 'datetime',
        'ai_applied_at' => 'datetime',
        'submitted_at' => 'datetime',
    ];

    public function plan(): BelongsTo
    {
        return $this->belongsTo(PmOperationPlan::class, 'plan_id');
    }
}
