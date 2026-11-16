<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** AI Settings: each user's automations and writing preferences; the model of each Claude call (for costs). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->json('ai_settings')->nullable(); // App\Services\AiSettings (null: the defaults)
        });
        Schema::table('integration_logs', function (Blueprint $table) {
            $table->string('model')->nullable(); // Claude calls only; older rows: unknown
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('ai_settings'));
        Schema::table('integration_logs', fn (Blueprint $table) => $table->dropColumn('model'));
    }
};
