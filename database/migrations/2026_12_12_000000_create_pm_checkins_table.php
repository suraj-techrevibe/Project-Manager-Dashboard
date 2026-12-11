<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // Check-in ticks. Keyed by the item (source + id), not by the view, so a tick in By team also shows in By project.
        // New table only: nothing in Taskmandu or in existing tables is touched.
        Schema::create('pm_checkins', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('source_type', 30);
            $table->string('source_id', 64);
            $table->timestamp('discussed_at')->nullable();
            $table->timestamp('fixed_at')->nullable();
            $table->text('note')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'source_type', 'source_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_checkins');
    }
};
