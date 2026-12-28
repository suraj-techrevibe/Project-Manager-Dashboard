<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;\nuse Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class PmSystemSpecification extends Model
{
    protected $table = 'pm_system_specifications';
    protected $guarded = [];
    public function business(): BelongsTo { return $this->belongsTo(PmBusiness::class, 'business_id'); }\n\n    protected $casts = ['structure' => 'array', 'references' => 'array', 'ideas' => 'array'];
}
