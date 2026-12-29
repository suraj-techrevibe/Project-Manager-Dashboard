<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_operation_plans', function (Blueprint $table) {
            if (!Schema::hasColumn('pm_operation_plans', 'start_date')) $table->date('start_date')->nullable();
            if (!Schema::hasColumn('pm_operation_plans', 'target_date')) $table->date('target_date')->nullable();
        });

        if (!Schema::hasTable('pm_operation_plan_goals')) {
            Schema::create('pm_operation_plan_goals', function (Blueprint $table) {
                $table->id();
                $table->foreignId('plan_id')->constrained('pm_operation_plans')->cascadeOnDelete();
                $table->foreignId('goal_id')->constrained('pm_operation_goals')->cascadeOnDelete();
                $table->boolean('is_primary')->default(false);
                $table->timestamps();
                $table->unique(['plan_id', 'goal_id']);
                $table->index('goal_id');
            });
        }

        if (!Schema::hasTable('pm_roadmap_items')) {
            Schema::create('pm_roadmap_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('plan_id')->constrained('pm_operation_plans')->cascadeOnDelete();
                $table->foreignId('goal_id')->nullable()->constrained('pm_operation_goals')->nullOnDelete();
                $table->string('title', 200);
                $table->text('description')->nullable();
                $table->string('item_type', 32)->default('milestone');
                $table->integer('sequence')->default(0);
                $table->date('start_date')->nullable();
                $table->date('target_date')->nullable();
                $table->string('status', 24)->default('planned');
                $table->text('success_measure')->nullable();
                $table->foreignId('task_card_id')->nullable()->constrained('pm_cards')->nullOnDelete();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['plan_id', 'sequence']);
                $table->index('goal_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_roadmap_items');
        Schema::dropIfExists('pm_operation_plan_goals');
        Schema::table('pm_operation_plans', function (Blueprint $table) {
            if (Schema::hasColumn('pm_operation_plans', 'start_date')) $table->dropColumn('start_date');
            if (Schema::hasColumn('pm_operation_plans', 'target_date')) $table->dropColumn('target_date');
        });
    }
};
