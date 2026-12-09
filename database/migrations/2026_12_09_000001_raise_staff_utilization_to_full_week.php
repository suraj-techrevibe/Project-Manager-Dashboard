<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Staff were bookable for 70% of their 40 paid hours (28 h). Make the whole 40 h bookable.
 * Only staff still on the old 70% default are changed; any other value someone set is kept.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (DB::table('pm_plan_workspaces')->get() as $row) {
            $data = json_decode($row->data, true);
            if (! is_array($data) || empty($data['staff'])) {
                continue;
            }
            $changed = false;
            foreach ($data['staff'] as &$s) {
                if ((float) ($s['util'] ?? 70) === 70.0) {
                    $s['util'] = 100;
                    $changed = true;
                }
            }
            unset($s);
            if ($changed) {
                DB::table('pm_plan_workspaces')->where('id', $row->id)->update(['data' => json_encode($data)]);
            }
        }
    }

    public function down(): void {}
};
