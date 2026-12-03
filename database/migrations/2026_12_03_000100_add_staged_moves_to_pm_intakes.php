<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_intakes', function (Blueprint $table) {
            $table->json('staged_moves')->nullable();
            $table->json('applied_moves')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('pm_intakes', function (Blueprint $table) {
            $table->dropColumn(['staged_moves', 'applied_moves']);
        });
    }
};
