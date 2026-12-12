<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // What the Check-in page looked like the last time you pressed "Mark as checked" for a person or project.
        Schema::create('pm_checkin_seen', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('view', 10);
            $table->string('name', 200);
            $table->decimal('weight', 8, 2)->default(0);
            $table->json('items')->nullable();
            $table->timestamp('seen_at')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'view', 'name']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_checkin_seen');
    }
};
