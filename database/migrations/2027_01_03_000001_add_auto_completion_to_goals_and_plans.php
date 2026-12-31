<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['pm_operation_plans', 'pm_operation_goals'] as $name) {
            // Set only when completion was automatic: the status to go back to if work is reopened.
            Schema::table($name, fn (Blueprint $table) => $table->string('status_before_auto', 40)->nullable());
        }
    }

    public function down(): void
    {
        foreach (['pm_operation_plans', 'pm_operation_goals'] as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->dropColumn('status_before_auto'));
        }
    }
};
