<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One private workspace for the Plan manager: projects, tasks, plans, staff cost rates and settings.
        // `revision` stops a second browser tab from silently overwriting newer changes.
        Schema::create('pm_plan_workspaces', function (Blueprint $table) {
            $table->id();
            $table->longText('data');
            $table->unsignedInteger('revision')->default(1);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_plan_workspaces');
    }
};
