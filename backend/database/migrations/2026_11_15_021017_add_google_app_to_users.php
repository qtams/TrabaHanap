<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// A user's own Google OAuth client (Integrations → Use my own Google app). Empty: the server's .env client.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('google_client_id')->nullable();
            $table->text('google_client_secret')->nullable(); // encrypted (User casts)
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['google_client_id', 'google_client_secret']);
        });
    }
};
