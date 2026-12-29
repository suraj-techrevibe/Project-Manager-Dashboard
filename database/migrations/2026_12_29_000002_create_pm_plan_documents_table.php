<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_plan_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->nullable()->constrained('pm_businesses')->nullOnDelete();
            $table->string('title', 200);
            $table->string('status', 32)->default('Draft');
            $table->text('summary')->nullable();
            $table->json('meta')->nullable();      // header table: Owner, Repo, Last updated…
            $table->json('sections');              // [{heading, body}] — goals, plan, system design…
            $table->string('github_url', 500)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('business_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_plan_documents');
    }
};
