<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_proposals', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->nullable()->unique();
            $table->foreignId('business_id')->nullable()->constrained('pm_businesses')->nullOnDelete();
            $table->string('title', 200);
            $table->string('proposal_type', 30)->default('project');
            $table->string('priority', 20)->default('medium');
            $table->string('status', 30)->default('draft');
            $table->json('audience');
            $table->string('prepared_by', 160)->nullable();
            $table->text('summary')->nullable();
            $table->longText('problem')->nullable();
            $table->longText('proposed_solution')->nullable();
            $table->longText('deliverables')->nullable();
            $table->longText('expected_benefit')->nullable();
            $table->longText('risks')->nullable();
            $table->decimal('budget_amount', 12, 2)->nullable();
            $table->unsignedInteger('estimated_hours')->nullable();
            $table->date('start_date')->nullable();
            $table->date('target_date')->nullable();
            $table->date('decision_due')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestamp('submitted_at')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['status', 'business_id']);
        });

        Schema::create('pm_proposal_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('proposal_id')->constrained('pm_proposals')->cascadeOnDelete();
            $table->unsignedInteger('version')->default(1);
            $table->string('actor_role', 20);
            $table->string('actor_name', 160)->nullable();
            $table->string('action', 30);
            $table->text('comment')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['proposal_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_proposal_reviews');
        Schema::dropIfExists('pm_proposals');
    }
};
