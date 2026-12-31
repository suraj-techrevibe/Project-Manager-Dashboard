<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_cards', function (Blueprint $table) {
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamp('restored_at')->nullable();
            $table->index(['archived_at', 'completed_at']);
            $table->index(['project_id', 'archived_at']);
        });

        // Best date we have: the last Taskmandu activity, else the last local change.
        DB::table('pm_cards')->where('status', 'Completed')
            ->where(fn ($q) => $q->whereNull('review_status')->orWhere('review_status', '!=', 'PENDING'))
            ->update(['completed_at' => DB::raw('coalesce(last_activity_at, updated_at, created_at)')]);
    }

    public function down(): void
    {
        Schema::table('pm_cards', function (Blueprint $table) {
            $table->dropIndex(['archived_at', 'completed_at']);
            $table->dropIndex(['project_id', 'archived_at']);
            $table->dropColumn(['completed_at', 'archived_at', 'restored_at']);
        });
    }
};
