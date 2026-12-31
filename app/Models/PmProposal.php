<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PmProposal extends Model
{
    protected $table = 'pm_proposals';
    protected $guarded = [];

    protected $casts = [
        'audience' => 'array',
        'budget_amount' => 'decimal:2',
        'estimated_hours' => 'integer',
        'version' => 'integer',
        'start_date' => 'date:Y-m-d',
        'target_date' => 'date:Y-m-d',
        'decision_due' => 'date:Y-m-d',
        'submitted_at' => 'datetime',
        'decided_at' => 'datetime',
    ];

    public function business(): BelongsTo
    {
        return $this->belongsTo(PmBusiness::class, 'business_id');
    }

    public function reviews(): HasMany
    {
        return $this->hasMany(PmProposalReview::class, 'proposal_id')->orderBy('created_at')->orderBy('id');
    }
}
