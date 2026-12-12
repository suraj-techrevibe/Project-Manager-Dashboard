<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Snapshot of one person's or project's Check-in card at the last "Mark as checked". */
class PmCheckinSeen extends Model
{
    protected $table = 'pm_checkin_seen';

    protected $fillable = ['user_id', 'view', 'name', 'weight', 'items', 'seen_at'];

    protected $casts = ['items' => 'array', 'seen_at' => 'datetime', 'weight' => 'float'];
}
