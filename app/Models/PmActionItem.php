<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PmActionItem extends Model
{
    /** Notes older than this many days in the Inbox are flagged. */
    public const INBOX_DAYS = 2;
    /** Open items untouched for this many days are flagged as "not looked at". */
    public const STALE_DAYS = 5;
    public const KINDS = ['Action', 'Follow-up', 'Idea', 'Note', 'Rough note'];

    protected $fillable = [
        'user_id', 'kind', 'title', 'notes', 'original_text', 'business', 'project_name', 'source', 'priority', 'starred', 'sort_order', 'status',
        'due_date', 'follow_up_date', 'waiting_for', 'last_followed_up_at', 'completed_at', 'organised_at', 'sent_to', 'sent_at',
    ];

    protected $casts = [
        'starred' => 'boolean', 'due_date' => 'date:Y-m-d', 'follow_up_date' => 'date:Y-m-d',
        'completed_at' => 'datetime', 'last_followed_up_at' => 'datetime', 'organised_at' => 'datetime', 'sent_at' => 'datetime',
    ];

    public function events(): HasMany
    {
        return $this->hasMany(PmActionItemEvent::class)->latest('id');
    }

    public function isActive(): bool
    {
        return in_array($this->status, ['Open', 'Waiting'], true);
    }

    public function inInbox(): bool
    {
        return $this->organised_at === null;
    }

    /** Fixed sort group: lower is more urgent. 9 = finished. */
    public function rank(string $today): int
    {
        if (! $this->isActive()) return 9;
        $due = $this->due_date?->toDateString();
        $follow = $this->follow_up_date?->toDateString();
        if ($this->starred && $due && $due < $today) return 1;
        if ($follow && $follow <= $today) return 2;
        if ($this->starred) return 3;
        if ($due) return 4;
        if ($this->inInbox()) return 5;
        return 6;
    }
}
