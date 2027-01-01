<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_prompts', function (Blueprint $table) {
            $table->id();
            // 'goals' marks the saved version of the built-in prompt; prompts you add have no key.
            $table->string('key', 40)->nullable()->unique();
            $table->string('title', 120);
            $table->text('body');
            $table->unsignedBigInteger('updated_by')->nullable();
            $table->timestamps();
        });
        // Supabase serves public tables to its API keys unless row level security is on. The app owns the table.
        if (DB::getDriverName() === 'pgsql') DB::statement('ALTER TABLE pm_prompts ENABLE ROW LEVEL SECURITY');
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_prompts');
    }
};
