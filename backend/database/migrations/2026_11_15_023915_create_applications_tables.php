<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Applications (frontend: src/pages/applications): every job the user applied for, its timeline
 * (incl. emails found in Gmail), extra documents, and which Gmail messages were already read.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('applications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('job_posting_id')->nullable()->constrained()->nullOnDelete();
            // Company
            $table->string('company');
            $table->string('company_website')->nullable();
            $table->string('location')->nullable();
            $table->string('recruiter_name')->nullable();
            $table->string('recruiter_email')->nullable();
            $table->string('recruiter_phone')->nullable();
            // Job
            $table->string('position');
            $table->longText('job_description')->nullable();
            $table->string('salary_text')->nullable();
            $table->string('employment_type')->nullable(); // full_time | part_time | contract | freelance | internship
            $table->string('posting_url', 2048)->nullable();
            // Application
            $table->date('applied_at')->nullable();
            $table->string('method')->nullable(); // jobstreet | indeed | company_site | email | referral | other
            $table->string('source')->default('manual'); // manual | gmail | job_finder
            $table->string('status')->default('submitted'); // see Application::STATUSES
            $table->foreignId('resume_id')->nullable()->constrained()->nullOnDelete();
            $table->longText('cover_letter')->nullable();
            $table->text('screening_answers')->nullable();
            $table->string('reference_number')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'status']);
        });

        Schema::create('application_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('application_id')->constrained()->cascadeOnDelete();
            $table->string('type'); // prepared, submitted, viewed, under_review, assessment, interview, offer, rejected, closed, status, note, document, added
            $table->string('title');
            $table->text('detail')->nullable();
            $table->timestamp('occurred_at');
            $table->string('gmail_message_id')->nullable(); // events found in Gmail: link to the email
            $table->string('gmail_thread_id')->nullable();
            $table->json('email')->nullable(); // { subject, from }
            $table->timestamps();
            $table->index(['user_id', 'gmail_thread_id']);
        });

        Schema::create('application_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('application_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('file_path');
            $table->string('mime_type')->nullable();
            $table->unsignedInteger('file_size')->nullable();
            $table->timestamps();
        });

        // Every Gmail message the sync already read (job related or not), so it's never read twice.
        Schema::create('gmail_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('message_id');
            $table->string('kind')->nullable(); // what the AI said it was
            $table->foreignId('application_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamps();
            $table->unique(['user_id', 'message_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('gmail_messages');
        Schema::dropIfExists('application_documents');
        Schema::dropIfExists('application_events');
        Schema::dropIfExists('applications');
    }
};
