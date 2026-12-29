<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('pm_roadmap_items', 'task_details')) {
            Schema::table('pm_roadmap_items', fn (Blueprint $table) => $table->json('task_details')->nullable());
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('pm_roadmap_items', 'task_details')) {
            Schema::table('pm_roadmap_items', fn (Blueprint $table) => $table->dropColumn('task_details'));
        }
    }
};
