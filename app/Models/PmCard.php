<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmCard extends Model
{
    protected $guarded = [];

    protected $casts = [
        'due_at' => 'date',
        'last_activity_at' => 'datetime',
        'snoozed_until' => 'date',
        'verified' => 'boolean',
        'tags' => 'array',
        'estimated_hours' => 'float',
        'completed_at' => 'datetime',
        'archived_at' => 'datetime',
        'restored_at' => 'datetime',
    ];

    /** Reopening a task, or sending it back to review, un-archives it and resets the completion date. */
    protected static function booted(): void
    {
        static::saving(function (self $card) {
            if ($card->isDone()) {
                $card->completed_at ??= $card->last_activity_at ?? now();
            } else {
                $card->completed_at = $card->archived_at = $card->restored_at = null;
            }
        });
    }

    /** For LIST queries only. Deliberately not a global scope: every calculation must include archived cards. */
    public function scopeNotArchived($query)
    {
        return $query->whereNull('archived_at');
    }

    public function scopeArchived($query)
    {
        return $query->whereNotNull('archived_at');
    }

    /**
     * The one definition of "done": Completed and no longer waiting for QA. A task that is Completed with a pending
     * review is still open. Use these for every done/open count so tabs agree.
     */
    public function isDone(): bool
    {
        return $this->status === 'Completed' && strtoupper((string) $this->review_status) !== 'PENDING';
    }

    /** Still to be finished: not done and not cancelled. */
    public function isOpen(): bool
    {
        return $this->status !== 'Cancelled' && ! $this->isDone();
    }

    /** The status to count and label by: Completed with a pending review reads as In Review. */
    public function effectiveStatus(): string
    {
        return $this->status === 'Completed' && ! $this->isDone() ? 'In Review' : (string) $this->status;
    }

    public function scopeDone($query)
    {
        return $query->where('status', 'Completed')
            ->where(fn ($q) => $q->whereNull('review_status')->orWhere('review_status', '!=', 'PENDING'));
    }

    public function scopeOpen($query)
    {
        return $query->where(fn ($q) => $q->whereNull('status')
            ->orWhereNotIn('status', ['Completed', 'Cancelled'])
            ->orWhere(fn ($p) => $p->where('status', 'Completed')->where('review_status', 'PENDING')));
    }
}
