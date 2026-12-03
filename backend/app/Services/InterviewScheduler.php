<?php

namespace App\Services;

use App\Models\Application;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\Interview;
use App\Models\Profile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Interview Scheduler: reads interview invitations found by the Gmail Assistant, checks the offered
 * times against Google Calendar (and the user's other interviews), suggests one, and writes the reply.
 * Replies are only drafts: the user approves and sends them. Calendar events are added on Confirm.
 */
class InterviewScheduler
{
    private const CAL = 'https://www.googleapis.com/calendar/v3';

    public function __construct(private Google $google, private EmailAi $ai, private EmailAssistant $assistant) {}

    /** C. An interview conversation got a new message: read the details and create / update its interview. */
    public function detect(EmailThread $thread): ?Interview
    {
        $d = $this->ai->interview($thread->subject ?? '', self::rows($thread));
        $thread->update(['interview_scanned_at' => now()]); // read once: the scan doesn't read it again
        if ($d['kind'] === 'none') {
            return null;
        }
        $i = Interview::where('email_thread_id', $thread->id)->latest('id')->first() ?? new Interview(['email_thread_id' => $thread->id, 'status' => 'invited']);
        $tz = in_array($d['timezone'], timezone_identifiers_list(), true) ? $d['timezone'] : ($i->timezone ?? 'Asia/Manila');
        $slots = collect($d['slots'])->map(function ($s) use ($tz) {
            try {
                return Carbon::createFromFormat('Y-m-d H:i', "{$s['date']} {$s['time']}", $tz)->utc();
            } catch (\Throwable) {
                return null; // not a real date / time: left out rather than guessed
            }
        })->filter()->unique(fn ($c) => $c->timestamp)->sort()->values();

        $i->fill(array_filter([
            'company' => $d['company'] ?? $thread->company, 'position' => $d['position'] ?? $thread->position,
            'interviewer' => $d['interviewer'], 'recruiter_email' => $d['recruiter_email'] ?? $thread->sender_email,
            'type' => $d['type'], 'location' => $d['location'],
            'meeting_link' => $d['meeting_link'] && preg_match('#^https?://#', $d['meeting_link']) ? Str::limit($d['meeting_link'], 2040, '') : null,
            'duration_minutes' => $d['duration_minutes'] > 0 ? min($d['duration_minutes'], 480) : null,
        ]) + ['timezone' => $tz]);

        if ($d['kind'] === 'cancellation') {
            $i->status = 'cancelled';
            $this->removeEvent($i);
        } elseif ($slots->isNotEmpty()) {
            $set = $d['kind'] === 'scheduled' && $slots->count() === 1; // one fixed time: nothing left to choose
            $moved = $i->exists && $i->starts_at && ($d['kind'] === 'reschedule' || ! $slots->contains(fn ($s) => $s->eq($i->starts_at)));
            if ($moved && $i->status !== 'invited') {
                $i->rescheduled++;
            }
            if ($moved || ! $i->exists || $i->status === 'invited') {
                $i->status = $set ? 'confirmed' : 'invited';
                $i->options = $slots->map(fn ($s) => ['starts_at' => $s->toIso8601String(), 'conflict' => null])->all();
                $i->starts_at = $slots->count() === 1 ? $slots[0] : null;
            }
        }
        $i->application_id ??= $this->application($thread, $i)?->id;
        $i->save();

        if ($i->status !== 'cancelled') {
            try {
                $calendar = $i->status === 'confirmed' ? $this->calendar() : null;
                if ($calendar && ($calendar->settings['sync_events'] ?? true)) {
                    $this->addToCalendar($i); // like Confirm: a set time goes on the calendar
                }
                $this->availability($i);
            } catch (HttpException) {
                // Calendar unreachable: the times are shown without the check.
            }
        }

        return $i;
    }

    /** Interview conversations read before the scheduler existed (or while detection was off), not checked yet. */
    public static function unscanned()
    {
        return EmailThread::shown()->where('category', 'interview')->whereNull('interview_scanned_at')
            ->whereNotIn('id', Interview::whereNotNull('email_thread_id')->select('email_thread_id'));
    }

    /** Check a few of those (cheap model). Run by every Gmail Assistant sync and by "Find interviews". */
    public function scan(int $limit = 10): array
    {
        $threads = self::unscanned()->latest('last_message_at')->limit($limit)->get();
        $found = $threads->map(fn ($t) => $this->detect($t))->filter()->count();
        EmailThread::whereIn('id', $threads->pluck('id'))->update(['interview_scanned_at' => now()]);

        return ['read' => $threads->count(), 'found' => $found, 'remaining' => self::unscanned()->count()];
    }

    /** The reply the Gmail Assistant writes ahead for an invitation: accept a free time, or ask for another. */
    public function replyHint(EmailThread $thread): ?string
    {
        $i = Interview::where('email_thread_id', $thread->id)->where('status', 'invited')->latest('id')->first();
        $options = collect($i?->options ?? [])->filter(fn ($o) => Carbon::parse($o['starts_at'])->isFuture());
        if ($options->isEmpty()) {
            return null;
        }
        $free = $options->first(fn ($o) => ! $o['conflict']);

        return $free
            ? 'Accept the interview on '.self::when($i, Carbon::parse($free['starts_at'])).' (my calendar is free then) and thank them.'
            : 'The times they offered clash with my schedule. Thank them and politely ask for another time, and ask them to suggest a few other dates and times.';
    }

    /** C.6 Check each offered time against Google Calendar and the user's other interviews. */
    public function availability(Interview $i): array
    {
        $options = collect($i->options ?? []);
        if ($options->isEmpty()) {
            return ['calendar' => $this->calendar() !== null];
        }
        $starts = $options->map(fn ($o) => Carbon::parse($o['starts_at']));
        [$busy, $checked] = $this->busy($i, $starts->min()->copy(), $starts->max()->copy()->addMinutes($i->duration_minutes));

        $i->update(['options' => $options->map(function ($o) use ($busy, $i) {
            $start = Carbon::parse($o['starts_at']);
            $end = $start->copy()->addMinutes($i->duration_minutes);
            $clash = collect($busy)->first(fn ($b) => $b[0]->lt($end) && $b[1]->gt($start));

            return ['starts_at' => $o['starts_at'], 'conflict' => $clash[2] ?? null];
        })->all()]);

        return ['calendar' => $checked];
    }

    // [[start, end, title]] between $from and $to, and whether Google Calendar was read.
    private function busy(Interview $except, Carbon $from, Carbon $to): array
    {
        $busy = Interview::where('status', 'confirmed')->where('id', '!=', $except->id ?? 0)->whereBetween('starts_at', [$from->copy()->subDay(), $to])->get()
            ->map(fn ($o) => [$o->starts_at, $o->starts_at->copy()->addMinutes($o->duration_minutes), 'Interview: '.($o->company ?? $o->position)])->all();

        $calendar = $this->calendar();
        if (! $calendar) {
            return [$busy, false];
        }
        foreach (array_unique(['primary', $calendar->settings['calendar_id'] ?? 'primary']) as $id) {
            $res = $this->google->get($calendar, self::CAL.'/calendars/'.rawurlencode($id).'/events', [
                'timeMin' => $from->toIso8601String(), 'timeMax' => $to->toIso8601String(), 'singleEvents' => 'true', 'maxResults' => 250,
            ], 'availability', log: false);
            foreach ($res['items'] ?? [] as $e) {
                // All-day events (holidays, birthdays) and "free" events don't block a time.
                if (! isset($e['start']['dateTime']) || ($e['transparency'] ?? null) === 'transparent' || ($e['status'] ?? null) === 'cancelled' || $e['id'] === $except->calendar_event_id) {
                    continue;
                }
                $busy[] = [Carbon::parse($e['start']['dateTime']), Carbon::parse($e['end']['dateTime']), $e['summary'] ?? 'Busy'];
            }
        }

        return [$busy, true];
    }

    // ---- D. Scheduling actions. Each writes the reply as a draft in the conversation (approved and sent by the user). ----

    public function confirm(Interview $i, Carbon $startsAt): Interview
    {
        if ($i->starts_at && ! $i->starts_at->eq($startsAt) && $i->status === 'confirmed') {
            $i->rescheduled++;
        }
        $i->update(['starts_at' => $startsAt, 'status' => 'confirmed', 'rescheduled' => $i->rescheduled]);
        $calendar = $this->calendar();
        if ($calendar && ($calendar->settings['sync_events'] ?? true)) {
            $this->addToCalendar($i);
        }

        // Already answered them (e.g. sent the reply from Gmail Assistant): no second confirmation email.
        if ($i->thread?->last_from_me) {
            return $i;
        }

        return $this->draft($i, 'Confirm that I will attend the interview on '.self::when($i, $startsAt).'. Repeat the meeting link or address if they gave one, and thank them.');
    }

    public function requestOther(Interview $i, ?string $note): Interview
    {
        return $this->draft($i, 'Thank them and politely say the offered times don’t work for me; ask for another schedule. '
            .($note ? "Say: {$note}" : 'Ask them to suggest a few other dates and times.'));
    }

    public function reschedule(Interview $i, ?string $note): Interview
    {
        $at = $i->starts_at ? ' on '.self::when($i, $i->starts_at) : '';
        $i->update(['status' => 'invited', 'rescheduled' => $i->rescheduled + 1, 'options' => []]);

        return $this->draft($i, "Politely ask to move the interview{$at} to another time, apologising for the change. "
            .($note ? "Reason or availability: {$note}" : 'Say something came up, without details, and ask them to suggest other dates and times.'));
    }

    public function cancel(Interview $i, ?string $note): Interview
    {
        $this->removeEvent($i);
        $i->update(['status' => 'cancelled']);
        $at = $i->starts_at ? ' on '.self::when($i, $i->starts_at) : '';

        return $this->draft($i, "Politely tell them I can no longer attend the interview{$at} and withdraw, thanking them for the opportunity. "
            .($note ? "Reason: {$note}" : 'Keep the reason general.'));
    }

    /** D. Add to (or update in) the Google Calendar chosen in Integrations. */
    public function addToCalendar(Interview $i): Interview
    {
        $calendar = $this->calendar();
        abort_unless($calendar, 409, 'Connect Google Calendar in Integrations to add interviews to it.');
        abort_unless($i->starts_at, 422, 'Set the interview date and time first.');
        $id = rawurlencode($calendar->settings['calendar_id'] ?? 'primary');
        $event = [
            'summary' => 'Interview: '.trim(($i->position ?? 'Interview').($i->company ? " – {$i->company}" : '')),
            'location' => $i->location ?: $i->meeting_link,
            'description' => collect([
                'Interviewer' => $i->interviewer, 'Recruiter' => $i->recruiter_email, 'Meeting link' => $i->meeting_link, 'Type' => ucfirst($i->type),
            ])->filter()->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n")."\n\nAdded by TrabaHanap.",
            'start' => ['dateTime' => $i->starts_at->copy()->tz($i->timezone)->toIso8601String(), 'timeZone' => $i->timezone],
            'end' => ['dateTime' => $i->starts_at->copy()->addMinutes($i->duration_minutes)->tz($i->timezone)->toIso8601String(), 'timeZone' => $i->timezone],
            'reminders' => ['useDefault' => false, 'overrides' => [['method' => 'popup', 'minutes' => 60], ['method' => 'popup', 'minutes' => 24 * 60]]],
        ];
        if ($i->calendar_event_id) {
            try {
                $this->google->send($calendar, 'patch', self::CAL."/calendars/{$id}/events/{$i->calendar_event_id}", $event, 'event');

                return $i;
            } catch (HttpException) {
                // deleted in Google Calendar: add it again
            }
        }
        $i->update(['calendar_event_id' => $this->google->send($calendar, 'post', self::CAL."/calendars/{$id}/events", $event, 'event')['id'] ?? null]);

        return $i;
    }

    /** E. Preparation notes (main model): company, the job, likely questions with answers from the user's background. */
    public function prepare(Interview $i): Interview
    {
        $app = $i->application ?? $this->application($i->thread, $i);
        $thread = $i->thread;
        $notes = $this->ai->prep(
            $i->only(['company', 'position', 'interviewer', 'type']),
            $app?->job_description,
            Profile::current()->data,
            $thread ? EmailAi::transcript($thread->subject ?? '', self::rows($thread)) : '',
        );
        $i->update(['prep' => $notes + ['written_at' => now()->toIso8601String()]]);

        return $i;
    }

    /** Company research with web search, so the user knows the employer before the interview. */
    public function research(Interview $i): Interview
    {
        if (! $i->company) {
            throw new HttpException(422, 'Add the company name first (Edit details).');
        }
        $domain = $i->recruiter_email ? Str::after($i->recruiter_email, '@') : null;
        $public = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com'];
        $found = $this->ai->company($i->company, $i->position, in_array($domain, $public, true) ? null : $domain);
        $i->update(['research' => $found + ['written_at' => now()->toIso8601String()]]);

        return $i;
    }

    private function draft(Interview $i, string $instruction): Interview
    {
        if ($i->thread) {
            $this->assistant->writeDraft($i->thread, $instruction);
        }

        return $i;
    }

    public function removeEvent(Interview $i): void
    {
        $calendar = $this->calendar();
        if ($calendar && $i->calendar_event_id) {
            try {
                $this->google->send($calendar, 'delete', self::CAL.'/calendars/'.rawurlencode($calendar->settings['calendar_id'] ?? 'primary')."/events/{$i->calendar_event_id}", [], 'event');
            } catch (HttpException) {
                // already gone
            }
        }
        $i->calendar_event_id = null;
        $i->save();
    }

    // The application this interview is for: linked to the conversation, or the same company and position.
    // Moves it to "Interview" (with a timeline entry) when it was still earlier in the process.
    private function application(?EmailThread $thread, Interview $i): ?Application
    {
        $app = $thread?->application_id ? Application::find($thread->application_id) : null;
        $app ??= $i->company ? Application::whereRaw('lower(company) = ?', [Str::lower($i->company)])
            ->when($i->position, fn ($q) => $q->whereRaw('lower(position) = ?', [Str::lower($i->position)]))->latest('id')->first() : null;
        if ($app && in_array($app->status, ['submitted', 'pending', 'under_review', 'assessment'], true)) {
            $app->update(['status' => 'interview', 'seen_at' => null]);
            $app->log('interview', 'Interview invitation', 'Found in Gmail by the Interview Scheduler.');
        }

        return $app;
    }

    private function calendar(): ?Integration
    {
        return Integration::where('service', 'calendar')->where('status', 'connected')->first();
    }

    private static function rows(EmailThread $thread): array
    {
        return $thread->messages()->get()->map->only(['from_me', 'from_name', 'from_email', 'sent_at', 'body'])->all();
    }

    // "Thursday, November 20, 2026 at 10:00 AM (Asia/Manila)"
    private static function when(Interview $i, Carbon $at): string
    {
        return $at->copy()->tz($i->timezone)->format('l, F j, Y \a\t g:i A')." ({$i->timezone})";
    }
}
