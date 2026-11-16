<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// A cover letter the AI wrote for this job (Matched Jobs → Prepare application).
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_jobs', function (Blueprint $table) {
            $table->json('cover_letter')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('user_jobs', function (Blueprint $table) {
            $table->dropColumn('cover_letter');
        });
    }
};
