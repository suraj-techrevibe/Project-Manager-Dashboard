<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_cards', function (Blueprint $table) {
            // Taskmandu keeps a submitted task's status as Completed and records
            // its review workflow separately as reviewStatus = PENDING.
            $table->string('review_status', 32)->default('NONE')->index()->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('pm_cards', function (Blueprint $table) {
            $table->dropColumn('review_status');
        });
    }
};
