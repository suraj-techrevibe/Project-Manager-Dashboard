<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('pm_action_items', function (Blueprint $table) {
            $table->unsignedInteger('sort_order')->nullable()->after('starred');
        });
    }

    public function down(): void
    {
        Schema::table('pm_action_items', function (Blueprint $table) {
            $table->dropColumn('sort_order');
        });
    }
};
