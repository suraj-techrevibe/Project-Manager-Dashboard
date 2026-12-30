<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class PmSystemSpecification extends Model
{
    protected $table = 'pm_system_specifications';
    protected $guarded = [];

    public function business(): BelongsTo
    {
        return $this->belongsTo(PmBusiness::class, 'business_id');
    }

    public function conversion(): HasOne
    {
        return $this->hasOne(PmSystemSpecificationConversion::class, 'specification_id');
    }

    protected $casts = [
        'structure' => 'array',
        'references' => 'array',
        'ideas' => 'array',
    ];
}
