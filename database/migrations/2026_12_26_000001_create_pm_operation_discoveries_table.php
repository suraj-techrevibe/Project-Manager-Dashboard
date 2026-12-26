<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_operation_discoveries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('plan_id')->unique()->constrained('pm_operation_plans')->cascadeOnDelete();
            $table->string('owner_name', 160)->nullable();
            $table->string('owner_email', 255)->nullable();
            $table->char('invite_token_hash', 64)->nullable()->unique();
            $table->timestamp('invite_expires_at')->nullable();
            $table->json('answers')->nullable();
            $table->longText('research_notes')->nullable();
            $table->longText('pasted_report')->nullable();
            $table->json('documents')->nullable();
            $table->json('ai_draft')->nullable();
            $table->string('ai_provider', 40)->nullable();
            $table->string('ai_model', 120)->nullable();
            $table->timestamp('ai_generated_at')->nullable();
            $table->timestamp('ai_applied_at')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_operation_discoveries');
    }
};
