<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\CalendarEvent;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\IntegrationLog;
use App\Models\Interview;
use App\Models\JobPosting;
use App\Models\Profile;
use App\Models\Resume;
use App\Models\UserJob;
use App\Services\AiSettings;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;

/** Dashboard (frontend: src/pages/Dashboard.jsx): where the job search stands, from every module. Free (no AI). */
class DashboardController extends Controller
{
    public function index()
    {
        Interview::completePast();
        $profile = Profile::current()->data;
        $apps = Application::whereNull('archived_at');
        $google = Integration::where('status', 'connected')->pluck('service');
        $inbox = EmailThread::shown();

        $upcoming = Interview::whereIn('status', ['invited', 'confirmed'])
            ->where(fn ($q) => $q->whereNull('starts_at')->orWhere('starts_at', '>=', now()))
            ->orderByRaw('starts_at is null')->orderBy('starts_at')->limit(5)
            ->get(['id', 'company', 'position', 'status', 'starts_at', 'timezone', 'type', 'meeting_link', 'options']);

        return [
            'name' => $profile['personal']['full_name'] ?: Auth::user()->name,
            'stats' => [
                'saved_jobs' => UserJob::whereNotNull('saved_at')->count(),
                'applications' => (clone $apps)->count(),
                'this_week' => (clone $apps)->where('applied_at', '>=', now()->startOfWeek()->toDateString())->count(),
                'last_week' => (clone $apps)->whereBetween('applied_at', [now()->subWeek()->startOfWeek()->toDateString(), now()->subWeek()->endOfWeek()->toDateString()])->count(),
                'interviews' => $upcoming->count(),
                'replies' => (clone $inbox)->whereNull('seen_at')->count(),
            ],
            // What needs the user now, most urgent first; each links to where it's done.
            'attention' => array_values(array_filter([
                ['key' => 'invites', 'n' => Interview::where('status', 'invited')->count(), 'link' => '/interviews'],
                ['key' => 'drafts', 'n' => (clone $inbox)->whereNotNull('draft')->count(), 'link' => '/gmail-assistant?view=drafts'],
                ['key' => 'needs_reply', 'n' => (clone $inbox)->where('needs_reply', true)->whereNull('draft')->count(), 'link' => '/gmail-assistant'],
                ['key' => 'new_apps', 'n' => (clone $apps)->whereNull('seen_at')->count(), 'link' => '/applications'],
            ], fn ($a) => $a['n'] > 0)),
            'setup' => [
                'resume' => Resume::exists(),
                'profile' => $profile['personal']['full_name'] !== '' && (count($profile['experience']) || collect($profile['skills'])->flatten()->filter()->isNotEmpty()),
                'gmail' => $google->contains('gmail'),
                'calendar' => $google->contains('calendar'),
                'ai_settings' => Auth::user()->ai_settings !== null,
            ],
            'upcoming' => $upcoming,
            // The next 7 days of the user's own calendar events (deadlines, follow-ups, meetings).
            'events' => CalendarEvent::where('ends_at', '>=', now())->where('starts_at', '<', now()->addDays(7))->orderBy('starts_at')->limit(5)
                ->get(['id', 'kind', 'title', 'company', 'starts_at', 'ends_at', 'all_day']),
            'recent' => (clone $apps)->latest('updated_at')->limit(5)->get(['id', 'company', 'position', 'status', 'method', 'applied_at', 'updated_at', 'seen_at']),
            'statuses' => (clone $apps)->selectRaw('status, count(*) n')->groupBy('status')->pluck('n', 'status'),
            ...$this->insightsData($apps, $inbox),
        ];
    }

    private const RESPONDED = ['under_review', 'assessment', 'interview', 'offer', 'declined', 'rejected'];

    // The extra panels: last 30 days, reply funnel, platforms, positions, employer messages, AI cost, job matches.
    private function insightsData($apps, $inbox): array
    {
        $all = (clone $apps)->get(['id', 'position', 'method', 'status', 'applied_at']);
        $days = $all->filter(fn ($a) => $a->applied_at)->countBy(fn ($a) => Carbon::parse($a->applied_at)->toDateString());
        $replied = fn ($g) => $g->whereIn('status', self::RESPONDED)->count();
        $reachedInterview = $all->filter(fn ($a) => in_array($a->status, ['interview', 'offer'], true))->pluck('id')
            ->merge(Interview::whereNotNull('application_id')->pluck('application_id'))->unique()->count();
        $month = IntegrationLog::where('service', 'claude')->where('action', '!=', 'test')->where('created_at', '>=', now()->startOfMonth())
            ->selectRaw('model, count(*) calls, coalesce(sum(input_tokens), 0) i, coalesce(sum(output_tokens), 0) o')->groupBy('model')->get();
        $checks = UserJob::whereNotNull('compatibility')->get()->filter(fn ($u) => is_numeric($u->compatibility['score'] ?? null));
        $best = $checks->sortByDesc(fn ($u) => $u->compatibility['score'])->first();

        return [
            'daily' => collect(range(29, 0))->map(fn ($ago) => ['date' => $d = now()->subDays($ago)->toDateString(), 'n' => $days[$d] ?? 0])->values(),
            'funnel' => ['applied' => $all->count(), 'replied' => $replied($all), 'interview' => $reachedInterview, 'offer' => $all->where('status', 'offer')->count()],
            'platforms' => $all->groupBy(fn ($a) => $a->method ?: 'other')->map(fn ($g, $m) => ['method' => $m, 'n' => $g->count(), 'replied' => $replied($g)])
                ->sortByDesc('n')->take(4)->values(),
            'positions' => $all->filter(fn ($a) => $a->position)->groupBy(fn ($a) => Str::lower(trim($a->position)))
                ->map(fn ($g) => ['position' => $g->countBy('position')->sortDesc()->keys()->first(), 'n' => $g->count(), 'replied' => $replied($g)])
                ->sortByDesc('n')->take(5)->values(),
            'messages' => (clone $inbox)->latest('last_message_at')->limit(3)
                ->get(['id', 'sender_name', 'sender_email', 'company', 'summary', 'category', 'last_message_at', 'seen_at', 'needs_reply', 'last_from_me']),
            'ai' => [
                'calls' => (int) $month->sum('calls'),
                'php' => round($month->sum(fn ($r) => AiSettings::cost($r->model, (int) $r->i, (int) $r->o)) * config('services.anthropic.usd_to_php'), 2),
            ],
            'matching' => [
                'checked' => $checks->count(),
                'average' => $checks->count() ? (int) round($checks->avg(fn ($u) => $u->compatibility['score'])) : null,
                'best' => $best ? ['score' => $best->compatibility['score'], 'title' => JobPosting::find($best->job_posting_id)?->title, 'job_id' => $best->job_posting_id] : null,
            ],
        ];
    }
}
