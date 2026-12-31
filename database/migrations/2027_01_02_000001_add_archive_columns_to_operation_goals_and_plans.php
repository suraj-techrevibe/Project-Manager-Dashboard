<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_operation_plans', function (Blueprint $table) {
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('restored_at')->nullable();
            $table->index(['archived_at', 'status']);
        });
        Schema::table('pm_operation_goals', function (Blueprint $table) {
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamp('restored_at')->nullable();
            $table->index(['archived_at', 'status']);
        });

        foreach (['pm_operation_plans', 'pm_operation_goals'] as $name) {
            DB::table($name)->where('status', 'completed')->update(['completed_at' => DB::raw('coalesce(updated_at, created_at)')]);
        }
    }

    public function down(): void
    {
        Schema::table('pm_operation_plans', function (Blueprint $table) {
            $table->dropIndex(['archived_at', 'status']);
            $table->dropColumn(['completed_at', 'restored_at']);
        });
        Schema::table('pm_operation_goals', function (Blueprint $table) {
            $table->dropIndex(['archived_at', 'status']);
            $table->dropColumn(['completed_at', 'archived_at', 'restored_at']);
        });
    }
};
