<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_system_specifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->nullable()->constrained('pm_businesses')->nullOnDelete();
            $table->string('name', 200);
            $table->enum('system_type', ['admin_dashboard', 'website']);
            $table->text('purpose')->nullable();
            $table->json('structure')->nullable();
            $table->json('references')->nullable();
            $table->json('ideas')->nullable();
            $table->longText('discussion_notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['business_id', 'system_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_system_specifications');
    }
};
