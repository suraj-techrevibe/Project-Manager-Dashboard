<?php

namespace App\Models\Concerns;

/** Goals and plans: remember when they were completed. Reopening one un-archives it. */
trait ArchivesWhenCompleted
{
    protected static function bootArchivesWhenCompleted(): void
    {
        static::saving(function ($model) {
            if (! $model->isDirty('status')) {
                return;
            }
            if ($model->status === 'completed') {
                $model->completed_at ??= now();
            } else {
                $model->completed_at = $model->archived_at = $model->restored_at = null;
            }
        });
    }
}
