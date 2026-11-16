<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Integrations page: each user's connected Google services (Gmail, Calendar), and a log of
 * calls to outside services (Claude usage, Google checks and errors).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('integrations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('service'); // gmail | calendar
            $table->string('email')->nullable(); // the Google account
            $table->json('scopes')->nullable();
            $table->text('access_token'); // encrypted (model casts)
            $table->text('refresh_token')->nullable(); // encrypted
            $table->timestamp('expires_at')->nullable();
            $table->string('status')->default('connected'); // connected | expired
            $table->json('settings')->nullable(); // calendar: calendar_id, calendar_name, sync_events
            $table->timestamp('connected_at')->nullable();
            $table->timestamp('last_checked_at')->nullable(); // last successful connection
            $table->timestamp('last_synced_at')->nullable(); // set by Applications / Interviews sync
            $table->timestamps();
            $table->unique(['user_id', 'service']);
        });

        Schema::create('integration_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('service'); // claude | gmail | calendar
            $table->string('action'); // e.g. analyze, connect, check, refresh
            $table->boolean('ok');
            $table->string('message', 500)->nullable();
            $table->unsignedInteger('input_tokens')->nullable(); // Claude calls
            $table->unsignedInteger('output_tokens')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'service', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('integration_logs');
        Schema::dropIfExists('integrations');
    }
};
