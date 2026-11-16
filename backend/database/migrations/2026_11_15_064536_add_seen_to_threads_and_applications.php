<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Seen / unseen: an employer's new message (Gmail Assistant) or a new application found in Gmail
 * stays highlighted, and in the bell, until the user opens it. What exists now counts as seen.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('email_threads', function (Blueprint $table) {
            $table->timestamp('seen_at')->nullable();
            $table->boolean('last_from_me')->default(false); // the latest message is the user's ("You replied")
        });
        Schema::table('applications', function (Blueprint $table) {
            $table->timestamp('seen_at')->nullable();
        });

        DB::table('email_threads')->update(['seen_at' => now()]);
        DB::table('applications')->update(['seen_at' => now()]);
        // Conversations whose latest message is the user's.
        foreach (DB::table('email_threads')->pluck('id') as $id) {
            $last = DB::table('email_messages')->where('email_thread_id', $id)->orderByDesc('sent_at')->orderByDesc('id')->value('from_me');
            DB::table('email_threads')->where('id', $id)->update(['last_from_me' => (bool) $last]);
        }
    }

    public function down(): void
    {
        Schema::table('email_threads', function (Blueprint $table) {
            $table->dropColumn(['seen_at', 'last_from_me']);
        });
        Schema::table('applications', function (Blueprint $table) {
            $table->dropColumn('seen_at');
        });
    }
};
