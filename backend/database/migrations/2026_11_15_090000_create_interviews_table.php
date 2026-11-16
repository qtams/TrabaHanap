<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Interview Scheduler: interviews found in Gmail Assistant conversations (or added by hand). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('interviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('email_thread_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('application_id')->nullable()->constrained()->nullOnDelete();
            $table->string('company')->nullable();
            $table->string('position')->nullable();
            $table->string('interviewer')->nullable();
            $table->string('recruiter_email')->nullable();
            $table->string('status')->default('invited'); // invited | confirmed | completed | cancelled
            $table->dateTime('starts_at')->nullable(); // UTC; null until a time is set
            $table->string('timezone')->default('Asia/Manila');
            $table->unsignedSmallInteger('duration_minutes')->default(60);
            $table->string('type')->default('video'); // video | phone | onsite | assessment | other
            $table->string('meeting_link', 2048)->nullable();
            $table->string('location')->nullable();
            $table->json('options')->nullable(); // times the employer offered: [{starts_at, busy, conflict}]
            $table->unsignedSmallInteger('rescheduled')->default(0); // times it was moved
            $table->string('calendar_event_id')->nullable();
            $table->json('prep')->nullable(); // AI preparation notes
            $table->text('notes')->nullable();
            $table->timestamps();
        });
        Schema::table('email_threads', function (Blueprint $table) {
            $table->timestamp('interview_scanned_at')->nullable(); // read by "Find interviews" (so not read again)
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('interviews');
        Schema::table('email_threads', fn (Blueprint $table) => $table->dropColumn('interview_scanned_at'));
    }
};
