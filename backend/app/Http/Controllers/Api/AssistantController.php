<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\Resume;
use App\Services\EmailAssistant;
use App\Services\GmailSync;
use Illuminate\Http\Request;

/** Gmail Assistant (frontend: src/pages/assistant): employer conversations, AI reading, reply drafts. */
class AssistantController extends Controller
{
    // ?archived=1 for the archived ones. Counts are always of the inbox (not archived).
    public function index(Request $request)
    {
        $inbox = EmailThread::shown();
        $gmail = Integration::where('service', 'gmail')->first();

        return [
            'threads' => EmailThread::shown($request->boolean('archived'))->latest('last_message_at')->limit(500)->get()->makeHidden(['draft']),
            'counts' => (clone $inbox)->selectRaw('category, count(*) n')->groupBy('category')->pluck('n', 'category'),
            'needs_reply' => (clone $inbox)->where('needs_reply', true)->count(),
            'archived_count' => EmailThread::shown(true)->count(),
            'drafts_count' => (clone $inbox)->whereNotNull('draft')->count(),
            'gmail' => $gmail ? [
                'email' => $gmail->email, 'status' => $gmail->status,
                'can_send' => in_array(EmailAssistant::COMPOSE, $gmail->scopes ?? [], true),
                'synced_at' => $gmail->settings['assistant_synced_at'] ?? null,
            ] : null,
        ];
    }

    // Drafts waiting for approval: every AI-written reply, with what the employer last wrote.
    // write: conversations that need a reply but have no draft yet (for "Write drafts for all").
    public function drafts()
    {
        $threads = EmailThread::shown()->whereNotNull('draft')->latest('last_message_at')->get();
        $last = \App\Models\EmailMessage::whereIn('email_thread_id', $threads->pluck('id'))->where('from_me', false)
            ->orderBy('sent_at')->get()->keyBy('email_thread_id');

        return [
            'drafts' => $threads->map(fn ($t) => [...$t->toArray(), 'their_message' => $last[$t->id]?->body ? mb_substr($last[$t->id]->body, 0, 1200) : null]),
            'write' => EmailThread::shown()->where('needs_reply', true)->whereNull('draft')->pluck('id'),
        ];
    }

    // For the bell in the header: how many conversations wait for the user's reply.
    public function summary()
    {
        return ['needs_reply' => EmailThread::shown()->where('needs_reply', true)->count()];
    }

    public function show(EmailThread $thread)
    {
        $thread->seen_at ?? $thread->update(['seen_at' => now()]); // opened: no longer unseen

        return $thread->load('messages');
    }

    // Free: how many conversations have something new. Then sync() reads them with the AI.
    public function syncStatus(EmailAssistant $assistant)
    {
        return ['pending' => count($assistant->pending(GmailSync::gmail())), 'batch' => EmailAssistant::BATCH];
    }

    public function sync(EmailAssistant $assistant)
    {
        return $assistant->run();
    }

    // Generate / regenerate: the AI writes a reply (optionally following the user's instruction).
    public function generate(Request $request, EmailThread $thread, EmailAssistant $assistant)
    {
        $instruction = $request->validate(['instruction' => ['nullable', 'string', 'max:500']])['instruction'] ?? null;

        return $assistant->writeDraft($thread, $instruction)->load('messages');
    }

    // Keep the user's edits in TrabaHanap.
    public function saveDraft(Request $request, EmailThread $thread)
    {
        $thread->update($request->validate(['draft' => ['nullable', 'string', 'max:20000']]));

        return $thread->load('messages');
    }

    public function gmailDraft(Request $request, EmailThread $thread, EmailAssistant $assistant)
    {
        return $assistant->saveGmailDraft($thread, $this->body($request))->load('messages');
    }

    public function send(Request $request, EmailThread $thread, EmailAssistant $assistant)
    {
        return $assistant->send($thread, $this->body($request))->load('messages');
    }

    // Done with it (no reply needed): takes it off the "needs reply" list.
    public function markDone(EmailThread $thread)
    {
        $thread->update(['needs_reply' => false]);

        return $thread->load('messages');
    }

    // Archive / unarchive ({ archived: bool }) and delete / restore ({ deleted: bool }), in TrabaHanap only.
    public function update(Request $request, EmailThread $thread)
    {
        $data = $request->validate(['archived' => ['sometimes', 'boolean'], 'deleted' => ['sometimes', 'boolean']]);
        $thread->update([
            ...(isset($data['archived']) ? ['archived_at' => $data['archived'] ? now() : null] : []),
            ...(isset($data['deleted']) ? ['deleted_at' => $data['deleted'] ? now() : null] : []),
        ]);

        return $thread;
    }

    // ---- New email: apply for a job by email ----

    // The AI writes the email (subject, body, facts to fill); nothing is saved or sent yet.
    public function composeGenerate(Request $request, EmailAssistant $assistant)
    {
        $data = $request->validate([
            'company' => ['nullable', 'string', 'max:255'],
            'job_title' => ['required', 'string', 'max:255'],
            'job_description' => ['nullable', 'string', 'max:20000'],
            'resume_id' => ['nullable', 'integer'],
            'instruction' => ['nullable', 'string', 'max:500'],
            'links' => ['nullable', 'array'],
            'links.*' => [\Illuminate\Validation\Rule::in(['portfolio', 'github', 'linkedin'])],
        ]);
        $resume = isset($data['resume_id']) ? Resume::findOrFail($data['resume_id']) : null;

        return $assistant->composeApplication($data, $resume, $data['instruction'] ?? null, $data['links'] ?? []);
    }

    // send: false saves it as a Gmail draft; true sends it (and adds it to Applications).
    public function composeSend(Request $request, EmailAssistant $assistant)
    {
        $data = $request->validate([
            'to' => ['required', 'email', 'max:255'],
            'company' => ['nullable', 'string', 'max:255'],
            'job_title' => ['required', 'string', 'max:255'],
            'job_description' => ['nullable', 'string', 'max:20000'],
            'subject' => ['required', 'string', 'max:255'],
            'body' => ['required', 'string', 'max:20000'],
            'resume_id' => ['nullable', 'integer'],
            'send' => ['required', 'boolean'],
        ]);
        $data['company'] = trim((string) ($data['company'] ?? '')) ?: EmailAssistant::companyFromEmail($data['to']); // optional: from the address
        abort_if(preg_match('/\[[^\]]{2,60}\]/', $data['subject'].$data['body']), 422, 'Fill in the parts in [square brackets] first.');
        $resume = isset($data['resume_id']) ? Resume::findOrFail($data['resume_id']) : null;

        return $assistant->sendApplication($data, $resume, $data['send']);
    }

    private function body(Request $request): string
    {
        $body = $request->validate(['draft' => ['required', 'string', 'max:20000']])['draft'];
        abort_if(preg_match('/\[[^\]]{2,60}\]/', $body), 422, 'Fill in the parts in [square brackets] before saving or sending.');

        return $body;
    }
}
