<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Cover Letters: one per job, written by the AI from a resume (also the ones AI Job Finder wrote). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cover_letters', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('application_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('job_posting_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('resume_id')->nullable()->constrained()->nullOnDelete();
            $table->string('company')->nullable();
            $table->string('position');
            $table->text('job_description')->nullable();
            $table->text('body');
            $table->json('add_if_true')->nullable(); // facts that would help, not in the resume (add only if true)
            $table->string('tone')->default('warm');
            $table->string('length')->default('standard');
            $table->string('paper')->default('letter'); // letter (short bond) | a4 | legal (long bond)
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cover_letters');
    }
};
