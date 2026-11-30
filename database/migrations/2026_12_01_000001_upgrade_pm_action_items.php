<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('pm_action_items', function (Blueprint $table) {
            $table->boolean('starred')->default(false)->after('priority');
            $table->date('follow_up_date')->nullable()->after('due_date');
            $table->string('waiting_for', 120)->nullable()->after('follow_up_date');
            $table->timestamp('last_followed_up_at')->nullable()->after('waiting_for');
            $table->text('original_text')->nullable()->after('notes');
            $table->timestamp('organised_at')->nullable()->after('completed_at');
            $table->string('sent_to', 40)->nullable()->after('organised_at');
            $table->timestamp('sent_at')->nullable()->after('sent_to');
        });

        // Existing records: actions were already structured, so they are organised. Rough notes land in the Inbox.
        DB::table('pm_action_items')->where('kind', 'Action')->update(['organised_at' => DB::raw('created_at')]);

        Schema::create('pm_action_item_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('pm_action_item_id')->constrained('pm_action_items')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('type', 20); // follow_up | sent | note
            $table->text('body')->nullable();
            $table->date('follow_up_date')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_action_item_events');
        Schema::table('pm_action_items', function (Blueprint $table) {
            $table->dropColumn(['starred', 'follow_up_date', 'waiting_for', 'last_followed_up_at', 'original_text', 'organised_at', 'sent_to', 'sent_at']);
        });
    }
};
