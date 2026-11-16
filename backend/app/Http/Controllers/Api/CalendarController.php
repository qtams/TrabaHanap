<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CalendarEvent;
use App\Models\Integration;
use App\Models\Interview;
use App\Services\Google;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Calendar (frontend: src/pages/calendar): one feed of the user's own events, confirmed interviews
 * (managed in Interview Scheduler) and the events already in their Google Calendar (read-only here).
 * Own events are copied to Google Calendar when it's connected, and kept in step on edit / delete.
 */
class CalendarController extends Controller
{
    private const CAL = 'https://www.googleapis.com/calendar/v3';

    // shortcut: one time zone for all-day dates and Google events (Philippines first); per-user zones if users abroad need it.
    private const TZ = 'Asia/Manila';

    public function __construct(private Google $google) {}

    /** ?from=&to= (ISO): everything in that range, in one shape. */
    public function index(Request $request)
    {
        $range = $request->validate(['from' => ['required', 'date'], 'to' => ['required', 'date', 'after:from']]);
        $from = Carbon::parse($range['from'])->utc();
        $to = Carbon::parse($range['to'])->utc();
        abort_if($from->diffInDays($to) > 62, 422, 'Ask for at most two months at a time.');

        $own = CalendarEvent::where('starts_at', '<', $to)->where('ends_at', '>', $from)->get()->map(fn ($e) => [
            ...$e->only(['kind', 'title', 'company', 'position', 'all_day', 'location', 'meeting_link', 'description', 'reminder_minutes', 'application_id']),
            'id' => "e{$e->id}", 'record_id' => $e->id, 'source' => 'trabahanap',
            'starts_at' => $e->starts_at->toIso8601String(), 'ends_at' => $e->ends_at->toIso8601String(), 'synced' => (bool) $e->google_event_id,
        ]);

        // Confirmed / completed at their time; invitations not answered yet (tentative) at each time offered.
        $fromInterviews = collect();
        foreach (Interview::whereIn('status', ['invited', 'confirmed', 'completed'])->get() as $i) {
            $tentative = $i->status === 'invited';
            $times = $tentative && $i->options ? collect($i->options)->map(fn ($o) => Carbon::parse($o['starts_at'])) : collect([$i->starts_at])->filter();
            foreach ($times->values() as $n => $at) {
                if (! $at->between($from->copy()->subDay(), $to)) {
                    continue;
                }
                $fromInterviews->push([
                    'id' => "i{$i->id}-{$n}", 'record_id' => $i->id, 'source' => 'interview', 'kind' => $i->type === 'assessment' ? 'assessment' : 'interview',
                    'title' => trim(($tentative ? 'Offered: ' : '').($i->type === 'assessment' ? 'Assessment' : 'Interview').($i->company ? " – {$i->company}" : '')),
                    'company' => $i->company, 'position' => $i->position, 'all_day' => false, 'status' => $i->status, 'tentative' => $tentative,
                    'starts_at' => $at->toIso8601String(), 'ends_at' => $at->copy()->addMinutes($i->duration_minutes)->toIso8601String(),
                    'location' => $i->location, 'meeting_link' => $i->meeting_link,
                    'description' => collect(['Interviewer' => $i->interviewer, 'Recruiter' => $i->recruiter_email])->filter()->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n") ?: null,
                    'reminder_minutes' => $i->calendar_event_id ? 60 : null, 'synced' => (bool) $i->calendar_event_id,
                ]);
            }
        }

        // D. Events already in Google Calendar (minus the ones TrabaHanap put there, shown above).
        $calendar = $this->calendar();
        $google = collect();
        $error = null;
        if ($calendar) {
            $ours = CalendarEvent::whereNotNull('google_event_id')->pluck('google_event_id')->merge(Interview::whereNotNull('calendar_event_id')->pluck('calendar_event_id'))->flip();
            try {
                foreach (array_unique(['primary', $calendar->settings['calendar_id'] ?? 'primary']) as $cal) {
                    $res = $this->google->get($calendar, self::CAL.'/calendars/'.rawurlencode($cal).'/events', [
                        'timeMin' => $from->toIso8601String(), 'timeMax' => $to->toIso8601String(), 'singleEvents' => 'true', 'orderBy' => 'startTime', 'maxResults' => 500,
                    ], 'calendar', log: false);
                    foreach ($res['items'] ?? [] as $g) {
                        if (isset($ours[$g['id']]) || ($g['status'] ?? null) === 'cancelled') {
                            continue;
                        }
                        $allDay = ! isset($g['start']['dateTime']);
                        $google->put($g['id'], [
                            'id' => "g{$g['id']}", 'source' => 'google', 'kind' => 'google', 'title' => $g['summary'] ?? '(no title)',
                            'all_day' => $allDay, 'busy' => ($g['transparency'] ?? null) !== 'transparent',
                            'starts_at' => Carbon::parse($g['start']['dateTime'] ?? $g['start']['date'], self::TZ)->toIso8601String(),
                            'ends_at' => Carbon::parse($g['end']['dateTime'] ?? $g['end']['date'], self::TZ)->toIso8601String(),
                            'location' => $g['location'] ?? null, 'meeting_link' => $g['hangoutLink'] ?? null,
                            'description' => isset($g['description']) ? mb_substr(strip_tags($g['description']), 0, 2000) : null,
                            'html_link' => $g['htmlLink'] ?? null,
                        ]);
                    }
                }
            } catch (HttpException $e) {
                $error = $e->getMessage(); // the rest of the calendar still shows
            }
        }

        return [
            'events' => $own->concat($fromInterviews)->concat($google->values())->sortBy('starts_at')->values(),
            'google' => $calendar ? ['email' => $calendar->email, 'name' => $calendar->settings['calendar_name'] ?? null, 'error' => $error] : null,
        ];
    }

    public function store(Request $request)
    {
        $event = CalendarEvent::create($this->fields($request));

        return response()->json($this->push($event), 201);
    }

    public function update(Request $request, CalendarEvent $event)
    {
        $event->update($this->fields($request));

        return $this->push($event);
    }

    public function destroy(CalendarEvent $event)
    {
        $calendar = $this->calendar();
        if ($calendar && $event->google_event_id) {
            try {
                $this->google->send($calendar, 'delete', $this->eventsUrl($calendar)."/{$event->google_event_id}", [], 'event');
            } catch (HttpException) {
                // already gone in Google
            }
        }
        $event->delete();

        return response()->noContent();
    }

    // Create / update the copy in Google Calendar. A failure keeps the event here and says why.
    private function push(CalendarEvent $e): array
    {
        $calendar = $this->calendar();
        $error = null;
        if ($calendar && ($calendar->settings['sync_events'] ?? true)) {
            $local = fn (Carbon $c) => $c->copy()->tz(self::TZ);
            $body = [
                'summary' => $e->title,
                'location' => $e->location ?: $e->meeting_link,
                'description' => trim(collect(['Company' => $e->company, 'Position' => $e->position, 'Meeting link' => $e->meeting_link])->filter()->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n")
                    ."\n\n".($e->description ?? '')."\n\nAdded by TrabaHanap."),
                'start' => $e->all_day ? ['date' => $local($e->starts_at)->toDateString()] : ['dateTime' => $local($e->starts_at)->toIso8601String(), 'timeZone' => self::TZ],
                // All-day: Google's end date is the day after the last day.
                'end' => $e->all_day ? ['date' => $local($e->ends_at)->subSecond()->addDay()->toDateString()] : ['dateTime' => $local($e->ends_at)->toIso8601String(), 'timeZone' => self::TZ],
                'reminders' => ['useDefault' => false, 'overrides' => $e->reminder_minutes !== null ? [['method' => 'popup', 'minutes' => min($e->reminder_minutes, 40320)]] : []],
            ];
            try {
                $done = false;
                if ($e->google_event_id) {
                    try {
                        $this->google->send($calendar, 'patch', $this->eventsUrl($calendar)."/{$e->google_event_id}", $body, 'event');
                        $done = true;
                    } catch (HttpException) {
                        // deleted in Google: add it again below
                    }
                }
                if (! $done) {
                    $e->update(['google_event_id' => $this->google->send($calendar, 'post', $this->eventsUrl($calendar), $body, 'event')['id'] ?? null]);
                }
            } catch (HttpException $ex) {
                $error = "Saved in TrabaHanap, but not in Google Calendar: {$ex->getMessage()}";
            }
        }

        return ['event' => $e->fresh(), 'sync_error' => $error];
    }

    private function fields(Request $request): array
    {
        $data = $request->validate([
            'kind' => ['required', Rule::in(CalendarEvent::KINDS)],
            'title' => ['required', 'string', 'max:255'],
            'company' => ['nullable', 'string', 'max:255'],
            'position' => ['nullable', 'string', 'max:255'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'all_day' => ['boolean'],
            'location' => ['nullable', 'string', 'max:255'],
            'meeting_link' => ['nullable', 'url', 'max:2048'],
            'description' => ['nullable', 'string', 'max:5000'],
            'reminder_minutes' => ['nullable', 'integer', 'min:0', 'max:40320'],
            'application_id' => ['nullable', 'integer'],
        ], ['ends_at.after' => 'The end must be after the start.', 'meeting_link.url' => 'The meeting link must start with https://.']);
        $data['starts_at'] = Carbon::parse($data['starts_at'])->utc();
        $data['ends_at'] = Carbon::parse($data['ends_at'])->utc();

        return $data;
    }

    private function calendar(): ?Integration
    {
        return Integration::where('service', 'calendar')->where('status', 'connected')->first();
    }

    private function eventsUrl(Integration $calendar): string
    {
        return self::CAL.'/calendars/'.rawurlencode($calendar->settings['calendar_id'] ?? 'primary').'/events';
    }
}
