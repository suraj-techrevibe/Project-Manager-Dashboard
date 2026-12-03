<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pm_intakes', function (Blueprint $table) {
            $table->string('client_name', 200)->nullable();
            $table->string('project_to_create', 200)->nullable();
            $table->decimal('estimate_hours', 8, 2)->nullable();
            $table->json('allocations')->nullable();
            $table->string('fit_status', 20)->nullable();
            $table->timestamp('fit_checked_at')->nullable();
            $table->string('legacy_key', 40)->nullable()->unique();
        });
    }

    public function down(): void
    {
        Schema::table('pm_intakes', function (Blueprint $table) {
            $table->dropUnique(['legacy_key']);
            $table->dropColumn(['client_name', 'project_to_create', 'estimate_hours', 'allocations', 'fit_status', 'fit_checked_at', 'legacy_key']);
        });
    }
};
