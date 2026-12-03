<?php

namespace Tests\Feature;

use App\Models\Application;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\Interview;
use App\Services\EmailAi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class InterviewTest extends TestCase
{
    use RefreshDatabase;

    private function invitation(): EmailThread
    {
        $thread = EmailThread::create(['thread_id' => 'th1', 'relevant' => true, 'category' => 'interview', 'subject' => 'Interview', 'company' => 'Acme', 'position' => 'Web Developer', 'sender_email' => 'ana@acme.ph', 'needs_reply' => true]);
        $thread->messages()->create(['message_id' => 'm1', 'from_me' => false, 'from_email' => 'ana@acme.ph', 'sent_at' => now(), 'body' => 'Can you do Nov 20 10 AM or 2 PM?']);

        return $thread;
    }

    private function calendar(): void
    {
        Integration::create(['service' => 'calendar', 'email' => 'me@gmail.com', 'scopes' => [], 'access_token' => 't', 'expires_at' => now()->addHour(), 'status' => 'connected',
            'settings' => ['calendar_id' => 'primary', 'calendar_name' => 'Me', 'sync_events' => true]]);
    }

    public function test_invitation_is_checked_against_the_calendar_and_confirmed(): void
    {
        $this->travelTo('2026-11-15 00:00:00');
        $this->calendar();
        $app = Application::create(['company' => 'ACME', 'position' => 'Web developer', 'status' => 'submitted', 'method' => 'email', 'source' => 'manual']);
        $thread = $this->invitation();
        Http::fake([
            // A dentist appointment at 10:30 Manila time (02:30 UTC) clashes with the 10 AM slot.
            'www.googleapis.com/calendar/v3/calendars/primary/events?*' => Http::response(['items' => [
                ['id' => 'e1', 'summary' => 'Dentist', 'start' => ['dateTime' => '2026-11-20T10:30:00+08:00'], 'end' => ['dateTime' => '2026-11-20T11:30:00+08:00']],
                ['id' => 'e2', 'summary' => 'Holiday', 'start' => ['date' => '2026-11-20'], 'end' => ['date' => '2026-11-21']],
            ]]),
            'www.googleapis.com/calendar/v3/calendars/primary/events' => Http::response(['id' => 'ev1']),
        ]);
        $ai = $this->mock(EmailAi::class);
        $ai->shouldReceive('interview')->once()->andReturn([
            'kind' => 'invitation', 'company' => 'Acme', 'position' => 'Web Developer', 'interviewer' => 'Ana', 'recruiter_email' => 'ana@acme.ph',
            'type' => 'video', 'meeting_link' => 'https://meet.google.com/abc', 'location' => null, 'timezone' => null, 'duration_minutes' => 60,
            'slots' => [['date' => '2026-11-20', 'time' => '14:00'], ['date' => '2026-11-20', 'time' => '10:00'], ['date' => 'soon', 'time' => '9']],
        ]);

        $interview = app(\App\Services\InterviewScheduler::class)->detect($thread);

        $this->assertSame('Dentist', $interview->options[0]['conflict']); // sorted: 10:00 first
        $this->assertNull($interview->options[1]['conflict']); // the all-day holiday doesn't block 2 PM
        $this->assertCount(2, $interview->options); // "soon" isn't a date: left out
        $this->assertSame('interview', $app->fresh()->status);
        $this->assertStringContainsString('2:00 PM', app(\App\Services\InterviewScheduler::class)->replyHint($thread));

        $ai->shouldReceive('reply')->once()->withArgs(fn ($s, $m, $me, $instruction) => str_contains($instruction, 'Confirm'))->andReturn(['reply' => 'I confirm. Juan', 'to_fill' => []]);
        $this->postJson("/api/interviews/{$interview->id}/confirm", ['starts_at' => $interview->options[1]['starts_at']])
            ->assertOk()->assertJsonPath('status', 'confirmed')->assertJsonPath('calendar_event_id', 'ev1')->assertJsonPath('thread.draft', 'I confirm. Juan');
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && $r['start']['timeZone'] === 'Asia/Manila' && str_starts_with($r['start']['dateTime'], '2026-11-20T14:00'));

        $this->getJson('/api/interviews')->assertJsonPath('stats.upcoming', 1)->assertJsonPath('stats.total', 1);
    }

    public function test_confirm_after_replying_writes_no_second_email(): void
    {
        $thread = $this->invitation();
        $thread->update(['last_from_me' => true, 'needs_reply' => false]); // the reply was already sent from Gmail Assistant
        $i = Interview::create(['email_thread_id' => $thread->id, 'company' => 'Acme', 'status' => 'invited', 'options' => [['starts_at' => '2030-01-10T02:00:00+00:00', 'conflict' => null]]]);
        $this->mock(EmailAi::class)->shouldNotReceive('reply');

        $this->postJson("/api/interviews/{$i->id}/confirm", ['starts_at' => '2030-01-10T02:00:00+00:00'])
            ->assertOk()->assertJsonPath('status', 'confirmed')->assertJsonPath('thread.draft', null)->assertJsonPath('thread.last_from_me', true);
    }

    public function test_cancel_removes_the_calendar_event_and_past_ones_complete(): void
    {
        $this->calendar();
        Http::fake(['www.googleapis.com/*' => Http::response(null, 204)]);
        $this->mock(EmailAi::class); // no conversation: no draft, no AI
        $a = Interview::create(['company' => 'Acme', 'status' => 'confirmed', 'starts_at' => now()->addDay(), 'calendar_event_id' => 'ev1']);
        Interview::create(['company' => 'Beta', 'status' => 'confirmed', 'starts_at' => now()->subDays(2)]);

        $this->postJson("/api/interviews/{$a->id}/cancel")->assertOk()->assertJsonPath('status', 'cancelled')->assertJsonPath('calendar_event_id', null);
        Http::assertSent(fn (Request $r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/events/ev1'));

        $this->getJson('/api/interviews')->assertJsonPath('stats.completed', 1)->assertJsonPath('stats.cancelled', 1)->assertJsonPath('stats.upcoming', 0);
    }

    public function test_gmail_sync_adds_older_interview_emails_by_itself(): void
    {
        $this->invitation(); // read before the scheduler existed: no interview yet
        Integration::create(['service' => 'gmail', 'email' => 'me@gmail.com', 'scopes' => [], 'access_token' => 't', 'expires_at' => now()->addHour(), 'status' => 'connected']);
        Http::fake(['gmail.googleapis.com/*' => Http::response(['threads' => []])]); // nothing new in Gmail
        $ai = $this->mock(EmailAi::class);
        $ai->shouldReceive('interview')->once()->andReturn(['kind' => 'invitation', 'company' => 'Acme', 'position' => null, 'interviewer' => null, 'recruiter_email' => null,
            'type' => 'video', 'meeting_link' => null, 'location' => null, 'timezone' => null, 'duration_minutes' => 60, 'slots' => [['date' => '2030-01-10', 'time' => '10:00']]]);
        $ai->shouldReceive('reply')->andReturn(['reply' => 'Hi', 'to_fill' => []]);

        $this->postJson('/api/assistant/sync')->assertOk()->assertJsonPath('interviews', 1);
        $this->assertSame('Acme', Interview::sole()->company);
        $this->postJson('/api/assistant/sync')->assertJsonPath('interviews', 0); // checked once, not read again
    }

    public function test_company_research_uses_the_recruiter_domain_and_needs_a_company(): void
    {
        $ai = $this->mock(EmailAi::class);
        $ai->shouldReceive('company')->once()->with('Acme', 'Web Developer', 'acme.ph')
            ->andReturn(['text' => "## Overview\n- Makes widgets.", 'sources' => [['url' => 'https://acme.ph', 'title' => 'Acme']]]);
        $i = Interview::create(['company' => 'Acme', 'position' => 'Web Developer', 'recruiter_email' => 'ana@acme.ph', 'status' => 'invited']);

        $this->postJson("/api/interviews/{$i->id}/research")->assertOk()->assertJsonPath('research.sources.0.url', 'https://acme.ph');

        $none = Interview::create(['company' => '', 'status' => 'invited']);
        $this->postJson("/api/interviews/{$none->id}/research")->assertStatus(422);
    }

    public function test_manual_interview_time_is_in_its_time_zone(): void
    {
        $this->postJson('/api/interviews', ['company' => 'Acme', 'starts_at' => '2026-12-01 09:00', 'timezone' => 'Asia/Manila'])
            ->assertCreated()->assertJsonPath('starts_at', '2026-12-01T01:00:00.000000Z');
        $this->postJson('/api/interviews', ['company' => ''])->assertJsonValidationErrors('company');
    }
}
