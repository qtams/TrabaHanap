<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Gmail Assistant (frontend: src/pages/assistant): conversations with employers and recruiters, the
 * AI's reading of each one, and a reply draft. Messages are kept so the conversation can be shown.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('email_threads', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('thread_id');
            $table->string('history_id')->nullable(); // Gmail's: changes when the thread gets a new message
            $table->boolean('relevant')->default(false); // a real conversation with an employer / recruiter
            $table->string('subject')->nullable();
            // AI analysis (of the latest messages)
            $table->string('category')->nullable(); // interview | confirmation | assessment | follow_up | rejection | offer | other
            $table->string('sender_name')->nullable();
            $table->string('sender_email')->nullable();
            $table->string('company')->nullable();
            $table->string('position')->nullable();
            $table->text('summary')->nullable();
            $table->text('requested_action')->nullable();
            $table->string('interview_date')->nullable();
            $table->string('interview_time')->nullable();
            $table->string('meeting_link', 2048)->nullable();
            $table->string('deadline')->nullable();
            $table->boolean('needs_reply')->default(false);
            $table->string('analyzed_message_id')->nullable();
            // Reply
            $table->longText('draft')->nullable();
            $table->json('draft_notes')->nullable(); // facts to fill in or check
            $table->string('gmail_draft_id')->nullable();
            $table->timestamp('last_message_at')->nullable();
            $table->foreignId('application_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamps();
            $table->unique(['user_id', 'thread_id']);
            $table->index(['user_id', 'relevant', 'last_message_at']);
        });

        Schema::create('email_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('email_thread_id')->constrained()->cascadeOnDelete();
            $table->string('message_id'); // Gmail's id
            $table->string('rfc_message_id', 500)->nullable(); // the Message-ID header, for replying in the thread
            $table->string('from_name')->nullable();
            $table->string('from_email')->nullable();
            $table->text('to')->nullable();
            $table->boolean('from_me')->default(false);
            $table->timestamp('sent_at')->nullable();
            $table->longText('body')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'message_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_messages');
        Schema::dropIfExists('email_threads');
    }
};
