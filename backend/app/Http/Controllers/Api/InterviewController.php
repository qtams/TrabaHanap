<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Integration;
use App\Models\Interview;
use App\Services\EmailAssistant;
use App\Services\InterviewScheduler;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/** Interview Scheduler (frontend: src/pages/interviews). Replies are drafts the user sends from here. */
class InterviewController extends Controller
{
    private const THREAD = 'thread:id,subject,sender_name,sender_email,draft,draft_notes,needs_reply,last_from_me';

    public function index()
    {
        Interview::completePast();
        $all = Interview::query();
        $gmail = Integration::where('service', 'gmail')->first();

        return [
            'interviews' => Interview::with(self::THREAD)->orderByRaw('starts_at is null')->orderBy('starts_at')->get(),
            'stats' => [
                'total' => (clone $all)->count(),
                'upcoming' => (clone $all)->whereIn('status', ['invited', 'confirmed'])->where(fn ($q) => $q->whereNull('starts_at')->orWhere('starts_at', '>=', now()))->count(),
                'completed' => (clone $all)->where('status', 'completed')->count(),
                'rescheduled' => (clone $all)->where('rescheduled', '>', 0)->count(),
                'cancelled' => (clone $all)->where('status', 'cancelled')->count(),
            ],
            // Interview conversations read before the scheduler existed (for "Find interviews").
            'unscanned' => InterviewScheduler::unscanned()->count(),
            'calendar' => Integration::where('service', 'calendar')->where('status', 'connected')->exists(),
            'can_send' => in_array(EmailAssistant::COMPOSE, $gmail?->scopes ?? [], true),
        ];
    }

    public function show(Interview $interview)
    {
        return $interview->load(self::THREAD);
    }

    public function store(Request $request)
    {
        $interview = Interview::create($this->fields($request, new Interview) + ['status' => 'confirmed']);

        return $interview->load(self::THREAD);
    }

    public function update(Request $request, Interview $interview)
    {
        $interview->update($this->fields($request, $interview, partial: true));

        return $interview->load(self::THREAD);
    }

    public function destroy(Interview $interview, InterviewScheduler $scheduler)
    {
        if ($interview->status !== 'completed') {
            $scheduler->removeEvent($interview);
        }
        $interview->delete();

        return response()->noContent();
    }

    // C. Read the interview conversations found before the scheduler existed (cheap model, a few at a time).
    public function scan(InterviewScheduler $scheduler)
    {
        return $scheduler->scan();
    }

    // C.6 Check the offered times against the calendar again.
    public function availability(Interview $interview, InterviewScheduler $scheduler)
    {
        return [...$scheduler->availability($interview), 'interview' => $interview->fresh()->load(self::THREAD)];
    }

    public function confirm(Request $request, Interview $interview, InterviewScheduler $scheduler)
    {
        $at = $request->validate(['starts_at' => ['required', 'date']])['starts_at'];

        return $scheduler->confirm($interview, Carbon::parse($at)->utc())->fresh()->load(self::THREAD);
    }

    // request-other | reschedule | cancel, with an optional note for the reply.
    public function act(Request $request, Interview $interview, string $action, InterviewScheduler $scheduler)
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:500']])['note'] ?? null;
        match ($action) {
            'request-other' => $scheduler->requestOther($interview, $note),
            'reschedule' => $scheduler->reschedule($interview, $note),
            'cancel' => $scheduler->cancel($interview, $note),
        };

        return $interview->fresh()->load(self::THREAD);
    }

    public function calendar(Interview $interview, InterviewScheduler $scheduler)
    {
        return $scheduler->addToCalendar($interview)->fresh()->load(self::THREAD);
    }

    public function prepare(Interview $interview, InterviewScheduler $scheduler)
    {
        return $scheduler->prepare($interview)->fresh()->load(self::THREAD);
    }

    public function research(Interview $interview, InterviewScheduler $scheduler)
    {
        return $scheduler->research($interview)->fresh()->load(self::THREAD);
    }

    // starts_at: "2026-11-20 14:00" in the interview's time zone (or an ISO time with an offset).
    private function fields(Request $request, Interview $interview, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';
        $data = $request->validate([
            'company' => [$req, 'string', 'max:255'],
            'position' => ['nullable', 'string', 'max:255'],
            'interviewer' => ['nullable', 'string', 'max:255'],
            'recruiter_email' => ['nullable', 'email', 'max:255'],
            'starts_at' => ['nullable', 'date'],
            'timezone' => ['sometimes', Rule::in(timezone_identifiers_list())],
            'duration_minutes' => ['sometimes', 'integer', 'min:5', 'max:480'],
            'type' => ['sometimes', Rule::in(Interview::TYPES)],
            'meeting_link' => ['nullable', 'url', 'max:2048'],
            'location' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'status' => ['sometimes', Rule::in(Interview::STATUSES)],
        ], ['meeting_link.url' => 'The meeting link must start with https://.']);
        if (array_key_exists('starts_at', $data)) {
            $tz = $data['timezone'] ?? $interview->timezone ?? 'Asia/Manila';
            $data['starts_at'] = $data['starts_at'] ? Carbon::parse($data['starts_at'], $tz)->utc() : null;
        }

        return $data;
    }
}
