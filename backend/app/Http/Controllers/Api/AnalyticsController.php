<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\Interview;
use App\Models\JobPosting;
use App\Models\JobSearch;
use App\Models\Profile;
use App\Models\UserJob;
use App\Services\CareerAi;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Analytics (frontend: src/pages/analytics): numbers from the user's applications, interviews and job
 * matches. Filters (date, company, platform) apply to applications and interviews, not to job matches.
 */
class AnalyticsController extends Controller
{
    // A reply beyond "received": the employer did something with the application.
    private const RESPONDED = ['under_review', 'assessment', 'interview', 'offer', 'declined', 'rejected'];

    public function index(Request $request)
    {
        $f = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'company' => ['nullable', 'string', 'max:255'],
            'methods' => ['nullable', 'array'],
            'methods.*' => [Rule::in(Application::METHODS)],
        ]);
        $apps = $this->applications($f);
        $interviews = $this->interviews($f, $apps);

        return [
            'options' => [
                'companies' => Application::whereNull('archived_at')->whereNotNull('company')->orderBy('company')->distinct()->pluck('company'),
                'methods' => Application::whereNull('archived_at')->distinct()->pluck('method')->filter()->values(),
            ],
            'applications' => [
                'total' => $apps->count(),
                'responses' => $apps->whereIn('status', self::RESPONDED)->count(),
                'weekly' => $this->weekly($apps, $f),
                'monthly' => $this->monthly($apps, $f),
                'by_platform' => $apps->groupBy('method')->map(fn ($g, $m) => [
                    'method' => $m ?: 'other', 'n' => $g->count(), 'responses' => $g->whereIn('status', self::RESPONDED)->count(),
                ])->sortByDesc('n')->values(),
                'by_position' => $this->positions($apps, $interviews),
            ],
            'statuses' => collect(Application::STATUSES)->mapWithKeys(fn ($s) => [$s => $apps->where('status', $s)->count()]),
            'interviews' => $this->interviewStats($apps, $interviews),
            'matching' => $this->matching(),
            'insights' => Cache::get($this->insightsKey()),
            // For Export CSV.
            'rows' => $apps->map(fn ($a) => $a->only(['company', 'position', 'method', 'status', 'applied_at', 'location', 'salary_text']))->values(),
        ];
    }

    // E. Claude's insights from all the numbers (no filters). Kept until asked again.
    public function insights(CareerAi $ai)
    {
        $apps = $this->applications([]);
        abort_if($apps->count() < 3, 422, 'Add at least 3 applications first, so there is something to learn from.');
        $interviews = $this->interviews([], $apps);
        $byPlatform = $apps->groupBy('method')->map(fn ($g) => ['applications' => $g->count(), 'responses' => $g->whereIn('status', self::RESPONDED)->count()]);
        $matching = $this->matching();

        $result = $ai->insights([
            'applications' => $apps->count(),
            'responses' => $apps->whereIn('status', self::RESPONDED)->count(),
            'statuses' => $apps->countBy('status'),
            'by_platform' => $byPlatform,
            'by_position' => $this->positions($apps, $interviews)->take(12),
            'interviews' => $this->interviewStats($apps, $interviews),
            'job_matches' => collect($matching)->except('levels')->all(),
            'my_skills' => collect(Profile::current()->data['skills'])->flatten()->filter(fn ($s) => is_string($s) && $s !== '')->unique()->take(40)->values(), // grouped by category
        ]);
        $saved = $result + ['written_at' => now()->toIso8601String()];
        Cache::forever($this->insightsKey(), $saved);

        return $saved;
    }

    private function applications(array $f): Collection
    {
        return Application::whereNull('archived_at')
            ->when($f['from'] ?? null, fn ($q, $d) => $q->whereDate('applied_at', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->whereDate('applied_at', '<=', $d))
            ->when($f['company'] ?? null, fn ($q, $c) => $q->whereRaw('lower(company) = ?', [Str::lower($c)]))
            ->when($f['methods'] ?? null, fn ($q, $m) => $q->whereIn('method', $m))
            ->get(['id', 'company', 'position', 'method', 'status', 'applied_at', 'created_at', 'location', 'salary_text']);
    }

    // Interviews in the same filter: linked to a filtered application, or (unlinked) matching the company and dates.
    private function interviews(array $f, Collection $apps): Collection
    {
        $filtered = isset($f['from']) || isset($f['to']) || isset($f['company']) || isset($f['methods']);

        return Interview::all()->filter(function ($i) use ($f, $apps, $filtered) {
            if (! $filtered || ($i->application_id && $apps->contains('id', $i->application_id))) {
                return true;
            }
            if ($i->application_id || isset($f['methods'])) {
                return false;
            }
            $at = ($i->starts_at ?? $i->created_at)->toDateString();

            return (! isset($f['company']) || Str::lower((string) $i->company) === Str::lower($f['company']))
                && (! isset($f['from']) || $at >= $f['from']) && (! isset($f['to']) || $at <= $f['to']);
        })->values();
    }

    // C. Conversion: applications that reached an interview (status, or an interview linked to it).
    private function interviewStats(Collection $apps, Collection $interviews): array
    {
        $reached = $apps->filter(fn ($a) => in_array($a->status, ['interview', 'offer'], true) || $interviews->contains('application_id', $a->id))->count();

        return [
            'total' => $interviews->count(),
            'invitations' => $interviews->whereNotNull('email_thread_id')->count(),
            'completed' => $interviews->where('status', 'completed')->count(),
            'upcoming' => $interviews->filter(fn ($i) => in_array($i->status, ['invited', 'confirmed'], true) && (! $i->starts_at || $i->starts_at->isFuture()))->count(),
            'reached' => $reached,
            'offers' => $apps->where('status', 'offer')->count(),
            'conversion_rate' => $apps->count() ? round($reached / $apps->count(), 3) : null,
        ];
    }

    // A. Positions, grouped regardless of letter case, with how many got a reply or an interview.
    private function positions(Collection $apps, Collection $interviews): Collection
    {
        return $apps->filter(fn ($a) => $a->position)->groupBy(fn ($a) => Str::lower(trim($a->position)))->map(fn ($g) => [
            'position' => $g->countBy('position')->sortDesc()->keys()->first(), // the most common spelling
            'n' => $g->count(),
            'responses' => $g->whereIn('status', self::RESPONDED)->count(),
            'interviews' => $g->filter(fn ($a) => in_array($a->status, ['interview', 'offer'], true) || $interviews->contains('application_id', $a->id))->count(),
        ])->sortByDesc('n')->values();
    }

    // Weeks start on Monday. Default: the last 12 weeks; with dates, the weeks in that range (at most 26, the latest).
    private function weekly(Collection $apps, array $f): array
    {
        $end = Carbon::parse($f['to'] ?? 'today')->startOfWeek();
        $start = isset($f['from']) ? Carbon::parse($f['from'])->startOfWeek() : $end->copy()->subWeeks(11);
        $start = $start->max($end->copy()->subWeeks(25));
        $counts = $apps->filter(fn ($a) => $a->applied_at)->countBy(fn ($a) => Carbon::parse($a->applied_at)->startOfWeek()->toDateString());
        $out = [];
        for ($w = $start->copy(); $w->lte($end); $w->addWeek()) {
            $out[] = ['start' => $w->toDateString(), 'n' => $counts[$w->toDateString()] ?? 0];
        }

        return $out;
    }

    private function monthly(Collection $apps, array $f): array
    {
        $end = Carbon::parse($f['to'] ?? 'today')->startOfMonth();
        $start = isset($f['from']) ? Carbon::parse($f['from'])->startOfMonth() : $end->copy()->subMonths(11);
        $start = $start->max($end->copy()->subMonths(23));
        $counts = $apps->filter(fn ($a) => $a->applied_at)->countBy(fn ($a) => Carbon::parse($a->applied_at)->format('Y-m'));
        $out = [];
        for ($m = $start->copy(); $m->lte($end); $m->addMonth()) {
            $out[] = ['month' => $m->format('Y-m'), 'n' => $counts[$m->format('Y-m')] ?? 0];
        }

        return $out;
    }

    // D. From AI Job Finder: compatibility checks the user ran, and the jobs their searches found.
    private function matching(): array
    {
        $checked = UserJob::whereNotNull('compatibility')->get()->filter(fn ($u) => is_numeric($u->compatibility['score'] ?? null));
        $postings = JobPosting::whereIn('id', $checked->pluck('job_posting_id'))->get(['id', 'title', 'company'])->keyBy('id');
        $searched = JobPosting::whereIn('id', DB::table('job_posting_job_search')->whereIn('job_search_id', JobSearch::select('id'))->select('job_posting_id'))
            ->pluck('experience_level');

        return [
            'checked' => $checked->count(),
            'average_score' => $checked->count() ? (int) round($checked->avg(fn ($u) => $u->compatibility['score'])) : null,
            'top' => $checked->sortByDesc(fn ($u) => $u->compatibility['score'])->take(5)->map(fn ($u) => [
                'job_id' => $u->job_posting_id, 'title' => $postings[$u->job_posting_id]?->title, 'company' => $postings[$u->job_posting_id]?->company, 'score' => $u->compatibility['score'],
            ])->values(),
            'missing_skills' => $checked->flatMap(fn ($u) => collect($u->compatibility['skills'] ?? [])->where('status', 'missing')->pluck('skill'))
                ->filter()->groupBy(fn ($s) => Str::lower(trim($s))) // "React" and "react" are one skill, shown as first written
                ->map(fn ($g) => ['skill' => trim($g->first()), 'n' => $g->count()])->sortByDesc('n')->take(8)->values(),
            'levels' => $searched->countBy(fn ($l) => $l ?: 'unknown')->sortDesc()->map(fn ($n, $l) => ['level' => $l, 'n' => $n])->values(),
            'searched' => $searched->count(),
        ];
    }

    private function insightsKey(): string
    {
        return 'career-insights:'.Auth::id();
    }
}
