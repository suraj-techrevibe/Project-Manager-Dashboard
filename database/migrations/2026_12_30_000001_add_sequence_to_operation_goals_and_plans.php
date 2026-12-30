<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_operation_goals', function (Blueprint $table) {
            if (!Schema::hasColumn('pm_operation_goals', 'sequence')) {
                $table->unsignedInteger('sequence')->default(0)->index();
            }
        });

        Schema::table('pm_operation_plans', function (Blueprint $table) {
            if (!Schema::hasColumn('pm_operation_plans', 'sequence')) {
                $table->unsignedInteger('sequence')->default(0)->index();
            }
        });
    }

    public function down(): void
    {
        Schema::table('pm_operation_goals', function (Blueprint $table) {
            if (Schema::hasColumn('pm_operation_goals', 'sequence')) $table->dropColumn('sequence');
        });

        Schema::table('pm_operation_plans', function (Blueprint $table) {
            if (Schema::hasColumn('pm_operation_plans', 'sequence')) $table->dropColumn('sequence');
        });
    }
};
