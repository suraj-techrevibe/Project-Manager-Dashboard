<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    /** One "hours per week" setting replaces working_days x hours_per_day. The old columns stay so no data is lost. */
    public function up(): void
    {
        Schema::table('pm_cost_settings', function (Blueprint $table) {
            $table->decimal('weekly_hours', 5, 2)->default(40)->after('id');
        });
    }

    public function down(): void
    {
        Schema::table('pm_cost_settings', function (Blueprint $table) {
            $table->dropColumn('weekly_hours');
        });
    }
};
