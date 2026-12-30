<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The migration that added pm_subtasks.completed_at is dated before the one that creates the table, so a fresh
 * database never got the column and the Taskmandu sync failed on the first subtask.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('pm_subtasks') && ! Schema::hasColumn('pm_subtasks', 'completed_at')) {
            Schema::table('pm_subtasks', fn (Blueprint $table) => $table->timestamp('completed_at')->nullable()->after('status'));
        }
    }

    public function down(): void
    {
        // Left in place: older databases had the column from the earlier migration.
    }
};
