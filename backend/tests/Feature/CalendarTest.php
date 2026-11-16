<?php

namespace Tests\Feature;

use App\Models\CalendarEvent;
use App\Models\Integration;
use App\Models\Interview;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CalendarTest extends TestCase
{
    use RefreshDatabase;

    public function test_feed_merges_own_events_interviews_and_google(): void
    {
        Integration::create(['service' => 'calendar', 'email' => 'me@gmail.com', 'scopes' => [], 'access_token' => 't', 'expires_at' => now()->addHour(), 'status' => 'connected',
            'settings' => ['calendar_id' => 'primary', 'calendar_name' => 'Me', 'sync_events' => true]]);
        Http::fake([
            'www.googleapis.com/calendar/v3/calendars/primary/events?*' => Http::response(['items' => [
                ['id' => 'ev-int', 'summary' => 'Interview: Acme', 'start' => ['dateTime' => '2026-11-20T14:00:00+08:00'], 'end' => ['dateTime' => '2026-11-20T15:00:00+08:00']],
                ['id' => 'g1', 'summary' => 'Holiday', 'start' => ['date' => '2026-11-30'], 'end' => ['date' => '2026-12-01'], 'htmlLink' => 'https://calendar.google.com/x'],
            ]]),
            'www.googleapis.com/calendar/v3/calendars/primary/events' => Http::response(['id' => 'ev-own']),
            'www.googleapis.com/calendar/v3/calendars/primary/events/ev-own' => Http::response([]),
        ]);
        Interview::create(['company' => 'Acme', 'status' => 'confirmed', 'starts_at' => '2026-11-20 06:00:00', 'calendar_event_id' => 'ev-int']);

        $this->postJson('/api/calendar/events', ['kind' => 'follow_up', 'title' => 'Follow up with Beta', 'starts_at' => '2026-11-25T09:00:00+08:00', 'ends_at' => '2026-11-25T09:30:00+08:00', 'reminder_minutes' => 30])
            ->assertCreated()->assertJsonPath('event.google_event_id', 'ev-own')->assertJsonPath('sync_error', null);
        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && $r['reminders']['overrides'][0]['minutes'] === 30 && $r['start']['timeZone'] === 'Asia/Manila');

        $events = $this->getJson('/api/calendar?from=2026-11-01T00:00:00Z&to=2026-12-06T00:00:00Z')->assertOk()->json('events');
        $this->assertSame(['i', 'e', 'g'], array_map(fn ($e) => $e['id'][0], $events)); // the interview's Google copy isn't shown twice
        $this->assertTrue($events[2]['all_day']);
        $this->assertSame('2026-11-30T00:00:00+08:00', $events[2]['starts_at']);

        $id = CalendarEvent::sole()->id;
        $this->deleteJson("/api/calendar/events/{$id}")->assertNoContent();
        Http::assertSent(fn (Request $r) => $r->method() === 'DELETE' && str_ends_with($r->url(), '/events/ev-own'));
    }

    public function test_unanswered_invitations_show_as_tentative_at_each_offered_time(): void
    {
        Interview::create(['company' => 'Acme', 'status' => 'invited', 'options' => [
            ['starts_at' => '2026-11-20T02:00:00+00:00', 'conflict' => null], ['starts_at' => '2026-11-21T06:00:00+00:00', 'conflict' => null],
        ]]);
        Interview::create(['company' => 'Gone', 'status' => 'cancelled', 'starts_at' => '2026-11-20 02:00:00']);

        $this->getJson('/api/calendar?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z')
            ->assertJsonCount(2, 'events')
            ->assertJsonPath('events.0.tentative', true)->assertJsonPath('events.0.title', 'Offered: Interview – Acme')
            ->assertJsonPath('events.1.starts_at', '2026-11-21T06:00:00+00:00');
    }

    public function test_validation_and_no_google(): void
    {
        $this->postJson('/api/calendar/events', ['kind' => 'personal', 'title' => '', 'starts_at' => '2026-11-25T10:00:00Z', 'ends_at' => '2026-11-25T09:00:00Z'])
            ->assertJsonValidationErrors(['title', 'ends_at']);
        $this->postJson('/api/calendar/events', ['kind' => 'personal', 'title' => 'Gym', 'starts_at' => '2026-11-25T10:00:00Z', 'ends_at' => '2026-11-25T11:00:00Z'])
            ->assertCreated()->assertJsonPath('event.google_event_id', null);
        $this->getJson('/api/calendar?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z')->assertJsonCount(1, 'events')->assertJsonPath('google', null);
    }
}
