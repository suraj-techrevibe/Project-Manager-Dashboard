<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A Discussed / Fixed tick and "what was agreed" note on one Check-in item. */
class PmCheckin extends Model
{
    public const SOURCES = ['task', 'subtask', 'action', 'meeting', 'investigation', 'qa_review', 'qa_issue', 'request'];

    protected $fillable = ['user_id', 'source_type', 'source_id', 'discussed_at', 'fixed_at', 'note'];

    protected $casts = ['discussed_at' => 'datetime', 'fixed_at' => 'datetime'];
}
