<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Calendar: the user's own career events (assessments, follow-ups, deadlines, meetings, personal). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('calendar_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('application_id')->nullable()->constrained()->nullOnDelete();
            $table->string('kind'); // CalendarEvent::KINDS
            $table->string('title');
            $table->string('company')->nullable();
            $table->string('position')->nullable();
            $table->dateTime('starts_at'); // UTC
            $table->dateTime('ends_at');
            $table->boolean('all_day')->default(false);
            $table->string('location')->nullable();
            $table->string('meeting_link', 2048)->nullable();
            $table->text('description')->nullable();
            $table->unsignedInteger('reminder_minutes')->nullable(); // null: no reminder
            $table->string('google_event_id')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('calendar_events');
    }
};
