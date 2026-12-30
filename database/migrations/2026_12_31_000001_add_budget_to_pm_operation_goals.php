<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('pm_operation_goals', 'budget')) {
            Schema::table('pm_operation_goals', fn (Blueprint $table) => $table->json('budget')->nullable());
        }
    }

    public function down(): void
    {
        Schema::table('pm_operation_goals', fn (Blueprint $table) => $table->dropColumn('budget'));
    }
};
