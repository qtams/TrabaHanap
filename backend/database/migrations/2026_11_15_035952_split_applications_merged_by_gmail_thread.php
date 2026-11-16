<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Repair: the Gmail sync used to match emails by thread, and Gmail threads every JobStreet
 * "successfully submitted" email together, so several jobs were merged into one application.
 * Each application keeps its first "submitted" email; the other ones (and emails that were read but
 * not applied) are forgotten, so the next sync reads them again and creates their own applications.
 */
return new class extends Migration
{
    public function up(): void
    {
        $extra = DB::table('application_events')->where('type', 'submitted')->whereNotNull('gmail_message_id')
            ->orderBy('occurred_at')->orderBy('id')->get()
            ->groupBy('application_id')->flatMap(fn ($events) => $events->slice(1));

        foreach ($extra as $event) {
            DB::table('gmail_messages')->where('user_id', $event->user_id)->where('message_id', $event->gmail_message_id)->delete();
            DB::table('application_events')->where('id', $event->id)->delete();
        }

        // Read as an application email but not saved to any application: read again too.
        DB::table('gmail_messages')->whereNull('application_id')->whereNotIn('kind', ['not_application', 'closed'])->delete();
    }

    public function down(): void
    {
        // Not reversible: restore database/backup-before-thread-split.sqlite if needed.
    }
};
