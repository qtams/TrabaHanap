<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\ApplicationDocument;
use App\Models\ApplicationEvent;
use App\Models\Integration;
use App\Models\JobPosting;
use App\Services\GmailSync;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/** Applications page (frontend: src/pages/applications): list, details, timeline, documents, Gmail sync. */
class ApplicationController extends Controller
{
    public const STATUS_LABELS = [
        'submitted' => 'Submitted', 'pending' => 'Pending', 'under_review' => 'Under review', 'assessment' => 'Assessment',
        'interview' => 'Interview', 'offer' => 'Offer', 'declined' => 'Declined', 'rejected' => 'Rejected',
    ];

    // ?archived=1 for archived ones. Also returns counts per status (of the not-archived ones).
    public function index(Request $request)
    {
        $archived = $request->boolean('archived');

        return [
            'applications' => Application::when($archived, fn ($q) => $q->whereNotNull('archived_at'), fn ($q) => $q->whereNull('archived_at'))
                // email_id: the first email about it, so the table can open it in Gmail.
                ->addSelect(['email_id' => ApplicationEvent::select('gmail_message_id')->whereColumn('application_id', 'applications.id')
                    ->whereNotNull('gmail_message_id')->orderBy('occurred_at')->limit(1)])
                ->orderByDesc('applied_at')->orderByDesc('id')->get(),
            'counts' => Application::whereNull('archived_at')->selectRaw('status, count(*) as n')->groupBy('status')->pluck('n', 'status'),
            'archived_count' => Application::whereNotNull('archived_at')->count(),
            // Gmail: null = not connected; synced_at null = never synced (the hourly sync starts after the first one).
            'gmail' => Integration::where('service', 'gmail')->first(['status', 'last_synced_at'])?->only(['status', 'last_synced_at']),
        ];
    }

    public function show(Application $application)
    {
        $application->seen_at ?? $application->update(['seen_at' => now()]); // opened: no longer "New"

        return $application->load(['events', 'documents', 'resume']);
    }

    public function store(Request $request)
    {
        $app = Application::create($this->validated($request) + ['source' => 'manual', 'seen_at' => now()]);
        $app->log('added', 'Application added', null, $app->applied_at ?? now());

        return response()->json($app->load(['events', 'documents', 'resume']), 201);
    }

    // From Job Finder's Prepare application: the job's details, plus the cover letter written for it.
    public function fromJob(Request $request, JobPosting $job)
    {
        $data = $request->validate(['resume_id' => ['nullable', 'integer', Rule::exists('resumes', 'id')->where('user_id', $request->user()->id)]]);
        $existing = Application::where('job_posting_id', $job->id)->first();
        abort_if($existing, 409, 'This job is already in your applications.');

        $app = Application::create([
            'job_posting_id' => $job->id, 'company' => $job->company, 'location' => $job->location, 'position' => $job->title,
            'job_description' => $job->description, 'salary_text' => $job->salary_text, 'employment_type' => $job->employment_type,
            'posting_url' => $job->url, 'applied_at' => now()->toDateString(), 'source' => 'job_finder',
            'method' => in_array($job->source, Application::METHODS, true) ? $job->source : 'company_site', // e.g. remotive
            'status' => 'submitted', 'resume_id' => $data['resume_id'] ?? null, 'cover_letter' => $job->cover_letter['letter'] ?? null, 'seen_at' => now(),
        ]);
        $app->log('prepared', 'Application prepared', $job->cover_letter ? 'Resume and cover letter prepared in TrabaHanap.' : 'Prepared in TrabaHanap.');
        $app->log('submitted', 'Application submitted', 'Marked as applied from AI Job Finder.');

        return response()->json($app, 201);
    }

    // Edit any field; a new status also goes on the timeline. archived: true / false.
    public function update(Request $request, Application $application)
    {
        $data = $this->validated($request, partial: true);
        if ($request->has('archived')) {
            $data['archived_at'] = $request->boolean('archived') ? now() : null;
        }
        $old = $application->status;
        $application->update($data);
        if ($application->status !== $old) {
            $application->log('status', 'Status changed to '.self::STATUS_LABELS[$application->status]);
        }

        return $application->load(['events', 'documents', 'resume']);
    }

    public function destroy(Application $application)
    {
        $application->documents->each->delete(); // removes the files too
        $application->delete();

        return response()->noContent();
    }

    public function addNote(Request $request, Application $application)
    {
        $note = $request->validate(['note' => ['required', 'string', 'max:5000']])['note'];
        $application->log('note', 'Note', $note);

        return $application->load(['events', 'documents', 'resume']);
    }

    public function deleteEvent(Application $application, int $event)
    {
        $application->events()->where('type', 'note')->findOrFail($event)->delete(); // only notes can be removed

        return $application->load(['events', 'documents', 'resume']);
    }

    public function uploadDocument(Request $request, Application $application)
    {
        $file = $request->validate(['file' => ['required', 'file', 'max:10240', 'mimes:pdf,docx,doc,png,jpg,jpeg,txt']])['file'];
        $application->documents()->create([
            'name' => Str::limit($file->getClientOriginalName(), 250), 'file_path' => $file->store('application-documents', 'local'),
            'mime_type' => $file->getMimeType(), 'file_size' => $file->getSize(),
        ]);
        $application->log('document', 'Document added', $file->getClientOriginalName());

        return $application->load(['events', 'documents', 'resume']);
    }

    public function downloadDocument(Application $application, ApplicationDocument $document)
    {
        abort_unless($document->application_id === $application->id, 404);

        return response()->download(Storage::disk('local')->path($document->file_path), $document->name);
    }

    public function deleteDocument(Application $application, ApplicationDocument $document)
    {
        abort_unless($document->application_id === $application->id, 404);
        $document->delete();

        return $application->load(['events', 'documents', 'resume']);
    }

    // ---- Gmail ----

    // How many job emails are waiting to be read (free: no AI), and when Gmail was last synced.
    public function syncStatus(GmailSync $sync)
    {
        $gmail = GmailSync::gmail();

        return ['pending' => count($sync->pending($gmail)), 'last_synced_at' => $gmail->last_synced_at, 'batch' => GmailSync::BATCH];
    }

    // Read the next few job emails with the AI. Call again while remaining > 0.
    public function sync(GmailSync $sync)
    {
        return $sync->run();
    }

    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'company' => [$req, 'string', 'max:255'],
            'position' => [$req, 'string', 'max:255'],
            'status' => [$partial ? 'sometimes' : 'nullable', Rule::in(Application::STATUSES)],
            'company_website' => ['nullable', 'url', 'max:255'],
            'location' => ['nullable', 'string', 'max:255'],
            'recruiter_name' => ['nullable', 'string', 'max:255'],
            'recruiter_email' => ['nullable', 'email', 'max:255'],
            'recruiter_phone' => ['nullable', 'string', 'max:50'],
            'job_description' => ['nullable', 'string', 'max:50000'],
            'salary_text' => ['nullable', 'string', 'max:255'],
            'employment_type' => ['nullable', Rule::in(['full_time', 'part_time', 'contract', 'freelance', 'internship'])],
            'posting_url' => ['nullable', 'url', 'max:2048'],
            'applied_at' => ['nullable', 'date'],
            'method' => ['nullable', Rule::in(Application::METHODS)],
            'resume_id' => ['nullable', 'integer', Rule::exists('resumes', 'id')->where('user_id', $request->user()->id)],
            'cover_letter' => ['nullable', 'string', 'max:20000'],
            'screening_answers' => ['nullable', 'string', 'max:20000'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'starred' => ['sometimes', 'boolean'],
        ]) + ($partial ? [] : ['status' => $request->input('status') ?? 'submitted']);
    }
}
