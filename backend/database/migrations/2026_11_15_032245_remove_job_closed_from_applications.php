<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * "Job closed" is no longer tracked (the user doesn't want those emails). Removes its timeline
 * entries; applications known only from a "job closed" email go; the rest get the status of their
 * latest remaining email. Their Gmail messages stay marked as read, so they're never read again.
 */
return new class extends Migration
{
    private const STATUS = [
        'submitted' => 'submitted', 'viewed' => 'under_review', 'under_review' => 'under_review', 'assessment' => 'assessment',
        'interview' => 'interview', 'offer' => 'offer', 'rejected' => 'rejected',
    ];

    public function up(): void
    {
        DB::table('application_events')->where('type', 'closed')->delete();

        foreach (DB::table('applications')->where('status', 'closed')->pluck('id') as $id) {
            $events = DB::table('application_events')->where('application_id', $id)->orderBy('occurred_at')->orderBy('id')->get();
            if ($events->isEmpty()) {
                DB::table('applications')->where('id', $id)->delete();

                continue;
            }
            $last = $events->reverse()->first(fn ($e) => isset(self::STATUS[$e->type]));
            DB::table('applications')->where('id', $id)->update(['status' => $last ? self::STATUS[$last->type] : 'submitted']);
        }
    }

    public function down(): void
    {
        // Not reversible: restore database/backup-before-job-closed-cleanup.sqlite if needed.
    }
};
