<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Gmail Assistant: archive (back in the inbox when the employer writes again) and delete (hidden for
// good, so the sync never reads it again). Only in TrabaHanap; Gmail itself is not changed.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('email_threads', function (Blueprint $table) {
            $table->timestamp('archived_at')->nullable();
            $table->timestamp('deleted_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('email_threads', function (Blueprint $table) {
            $table->dropColumn(['archived_at', 'deleted_at']);
        });
    }
};
