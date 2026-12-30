<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_system_specification_conversions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('specification_id')->unique()->constrained('pm_system_specifications')->cascadeOnDelete();
            $table->foreignId('goal_id')->constrained('pm_operation_goals')->cascadeOnDelete();
            $table->foreignId('plan_id')->constrained('pm_operation_plans')->cascadeOnDelete();
            $table->foreignId('converted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_system_specification_conversions');
    }
};
