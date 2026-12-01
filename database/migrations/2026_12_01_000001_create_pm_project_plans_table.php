<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_project_plans', function (Blueprint $table) {
            $table->id();
            $table->string('title', 200);
            $table->string('business_project_id', 24);
            $table->string('business_project_name', 200);
            $table->text('brief')->nullable();
            $table->date('start_date')->nullable();
            $table->date('target_date')->nullable();
            $table->json('work_items');
            $table->json('rates');
            $table->decimal('contingency_percent', 5, 2)->default(0);
            $table->string('status', 32)->default('draft');
            $table->text('boss_feedback')->nullable();
            $table->string('created_by')->nullable();
            $table->string('submitted_by')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->string('approved_by')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->timestamps();
            $table->index(['business_project_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_project_plans');
    }
};
