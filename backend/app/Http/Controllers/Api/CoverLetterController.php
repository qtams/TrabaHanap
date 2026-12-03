<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\CoverLetter;
use App\Models\JobPosting;
use App\Models\Profile;
use App\Models\Resume;
use App\Models\UserJob;
use App\Services\JobAi;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Cover Letters (frontend: src/pages/coverLetters): one per job, written by the AI from a resume. */
class CoverLetterController extends Controller
{
    private const WITH = ['application', 'resume'];

    public function index()
    {
        $this->importFromJobFinder();

        return CoverLetter::with(self::WITH)->latest('updated_at')->get();
    }

    public function show(CoverLetter $letter)
    {
        return $letter->load(self::WITH);
    }

    // The job comes from a saved job (job_posting_id), an application (application_id), or is typed in.
    public function store(Request $request, JobAi $ai)
    {
        $data = $request->validate([
            'job_posting_id' => ['nullable', 'integer'],
            'application_id' => ['nullable', 'integer'],
            'company' => ['nullable', 'string', 'max:255'],
            'position' => ['nullable', 'string', 'max:255'],
            'job_description' => ['nullable', 'string', 'max:20000'],
            'resume_id' => ['nullable', 'integer'],
            'tone' => ['required', Rule::in(['formal', 'warm', 'direct'])],
            'length' => ['required', Rule::in(['short', 'standard', 'long'])],
            'paper' => ['required', Rule::in(CoverLetter::PAPERS)],
            'instruction' => ['nullable', 'string', 'max:500'],
        ]);
        if (! empty($data['job_posting_id'])) {
            $job = JobPosting::findOrFail($data['job_posting_id']);
            $data['company'] ??= $job->company;
            $data['position'] ??= $job->title;
            $data['job_description'] ??= $job->description;
        }
        if (! empty($data['application_id'])) {
            $app = Application::findOrFail($data['application_id']);
            $data['company'] ??= $app->company;
            $data['position'] ??= $app->position;
            $data['job_description'] ??= $app->job_description;
        }
        abort_unless($data['position'] ?? null, 422, 'Add the job title, so the letter can be written for it.');
        $resume = $this->resume($data['resume_id'] ?? null);

        $r = $ai->letter(self::job($data), $resume?->data ?? Profile::current()->data, $data['tone'], $data['length'], $data['instruction'] ?? null);
        $letter = CoverLetter::create([...collect($data)->except('instruction')->all(), 'resume_id' => $resume?->id, 'body' => $r['letter'], 'add_if_true' => $r['add_if_true']]);

        // For an application: on its timeline, and its cover letter when it has none yet.
        if ($app = $letter->application_id ? Application::find($letter->application_id) : null) {
            if (! $app->cover_letter) {
                $app->update(['cover_letter' => $letter->body]);
            }
            $app->log('note', 'Cover letter written', 'In Cover Letters.');
        }

        return response()->json($letter->load(self::WITH), 201);
    }

    // The user's edits (no AI): the text, the job's name, the paper.
    public function update(Request $request, CoverLetter $letter)
    {
        $letter->update($request->validate([
            'body' => ['sometimes', 'string', 'max:20000'],
            'company' => ['sometimes', 'nullable', 'string', 'max:255'],
            'position' => ['sometimes', 'string', 'max:255'],
            'paper' => ['sometimes', Rule::in(CoverLetter::PAPERS)],
        ]));

        return $letter->load(self::WITH);
    }

    // Write it again, following the user's instruction (and optionally a new tone / length).
    public function rewrite(Request $request, CoverLetter $letter, JobAi $ai)
    {
        $data = $request->validate([
            'instruction' => ['nullable', 'string', 'max:500'],
            'tone' => ['sometimes', Rule::in(['formal', 'warm', 'direct'])],
            'length' => ['sometimes', Rule::in(['short', 'standard', 'long'])],
        ]);
        $letter->fill(collect($data)->only(['tone', 'length'])->all());
        $resume = $letter->resume_id ? Resume::find($letter->resume_id) : null;
        $instruction = trim(($data['instruction'] ?? '')."\nMy current letter, to improve rather than start over:\n".$letter->body);

        $r = $ai->letter(self::job($letter->only(['company', 'position', 'job_description'])), $resume?->data ?? Profile::current()->data, $letter->tone, $letter->length, $instruction);
        $letter->update(['body' => $r['letter'], 'add_if_true' => $r['add_if_true']]);

        return $letter->load(self::WITH);
    }

    public function destroy(CoverLetter $letter)
    {
        $letter->delete();

        return response()->noContent();
    }

    // Letters written in AI Job Finder (stored on the saved job) show up here too, once.
    private function importFromJobFinder(): void
    {
        $have = CoverLetter::whereNotNull('job_posting_id')->pluck('job_posting_id');
        UserJob::whereNotNull('cover_letter')->whereNotIn('job_posting_id', $have)->get()->each(function ($u) {
            $job = JobPosting::find($u->job_posting_id);
            if (! $job || empty($u->cover_letter['letter'])) {
                return;
            }
            CoverLetter::create([
                'job_posting_id' => $job->id, 'company' => $job->company, 'position' => $job->title, 'job_description' => $job->description,
                'resume_id' => Resume::whereKey($u->cover_letter['resume_id'] ?? 0)->value('id'),
                'body' => $u->cover_letter['letter'], 'add_if_true' => $u->cover_letter['add_if_true'] ?? [],
            ]);
        });
    }

    private function resume(?int $id): ?Resume
    {
        if (! $id) {
            return null; // the Professional Profile is used instead
        }
        $resume = Resume::findOrFail($id);
        abort_unless($resume->data, 422, 'Extract that resume\'s information first (My Resume).');

        return $resume;
    }

    // The job, as the AI reads it.
    private static function job(array $d): string
    {
        $head = collect(['Title' => $d['position'] ?? null, 'Company' => $d['company'] ?? null])->filter()->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n");

        return "<job_posting>\n{$head}\n\n".Str::limit((string) ($d['job_description'] ?? ''), 15000)."\n</job_posting>";
    }
}
