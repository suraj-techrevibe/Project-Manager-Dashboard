<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One cost rate per person, set once and reused by every budget and weekly plan.
        Schema::create('pm_cost_rates', function (Blueprint $table) {
            $table->id();
            $table->string('name', 160);
            $table->string('name_key', 160)->unique();
            $table->string('employee_id', 100)->nullable()->index();
            $table->decimal('monthly_cost', 12, 2);
            $table->timestamps();
        });

        Schema::create('pm_cost_settings', function (Blueprint $table) {
            $table->id();
            $table->unsignedSmallInteger('working_days')->default(26);
            $table->decimal('hours_per_day', 4, 2)->default(6);
            $table->timestamps();
        });

        // Budgets belong to a business (= Taskmandu project). Each change after approval is a new revision.
        Schema::create('pm_project_budgets', function (Blueprint $table) {
            $table->id();
            $table->string('project_id', 24);
            $table->string('project_name', 200);
            $table->unsignedInteger('revision');
            $table->string('status', 16)->default('draft');
            $table->text('scope')->nullable();
            $table->date('start_date')->nullable();
            $table->date('target_date')->nullable();
            $table->decimal('contingency_percent', 5, 2)->default(0);
            $table->json('lines');
            // Frozen when the revision is approved.
            $table->decimal('approved_hours', 10, 2)->nullable();
            $table->decimal('approved_amount', 14, 2)->nullable();
            $table->string('approved_by', 160)->nullable();
            $table->date('approved_on')->nullable();
            $table->text('approval_note')->nullable();
            $table->string('created_by')->nullable();
            $table->string('approval_recorded_by')->nullable();
            $table->timestamps();
            $table->unique(['project_id', 'revision']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_project_budgets');
        Schema::dropIfExists('pm_cost_settings');
        Schema::dropIfExists('pm_cost_rates');
    }
};
