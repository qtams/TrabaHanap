<?php

namespace App\Services;

use App\Models\Application;
use App\Models\EmailMessage;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\IntegrationLog;
use App\Models\Interview;
use App\Models\Profile;
use App\Models\Resume;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Gmail Assistant: finds conversations with employers and recruiters, keeps their messages, has the AI
 * read each new message once, and writes reply drafts. Nothing is sent without the user pressing Send.
 */
class EmailAssistant
{
    private const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

    public const COMPOSE = 'https://www.googleapis.com/auth/gmail.compose';

    // Conversations that may be with an employer or recruiter. JobStreet / Indeed's own notices stay in
    // Applications; their recruiter messages (indeedemail.com, "new message") are included.
    public const QUERY = '(subject:(interview OR "job offer" OR "offer letter" OR "your application" OR "application for" OR applying OR applied'
        .' OR assessment OR exam OR shortlisted OR "next steps" OR hiring OR recruitment OR position OR "job opportunity")'
        .' OR from:indeedemail.com OR "new message from")'
        .' -from:jobstreet.com -from:indeed.com -category:promotions -category:social -in:chats';

    public const BATCH = 10; // conversations per request

    private const AUTO_DRAFTS = 3; // replies written ahead per run, for conversations that need one

    public function __construct(private Google $google, private EmailAi $ai) {}

    /** Conversations with something new since the last sync (first time: the last 90 days). */
    public function pending(Integration $gmail): array
    {
        $settings = $gmail->settings ?? [];
        $same = ($settings['assistant_query'] ?? null) === md5(self::QUERY) && isset($settings['assistant_synced_at']);
        $since = ($same ? Carbon::parse($settings['assistant_synced_at']) : now()->subDays(90))->subDay();

        $threads = [];
        $page = null;
        do {
            $res = $this->google->get($gmail, self::API.'/threads', array_filter(['q' => self::QUERY.' after:'.$since->timestamp, 'maxResults' => 100, 'pageToken' => $page]), 'assistant', log: false);
            foreach ($res['threads'] ?? [] as $t) {
                $threads[$t['id']] = $t['historyId'];
            }
            $page = $res['nextPageToken'] ?? null;
        } while ($page && count($threads) < 500);

        $known = EmailThread::whereIn('thread_id', array_keys($threads))->pluck('history_id', 'thread_id');

        return array_keys(array_filter($threads, fn ($history, $id) => ($known[$id] ?? null) !== $history, ARRAY_FILTER_USE_BOTH));
    }

    /** Read the next batch of changed conversations. */
    public function run(): array
    {
        $gmail = GmailSync::gmail();
        $pending = $this->pending($gmail);
        $batch = array_slice($pending, 0, self::BATCH);

        foreach ($batch as $id) {
            $this->syncThread($gmail, $id);
        }
        // Older interview emails not in Interview Scheduler yet: a few each run, before the drafts (they use the times).
        $interviews = AiSettings::on('interview_detection') ? app(InterviewScheduler::class)->scan()['found'] : 0;
        $drafted = $this->autoDraft();

        $remaining = count($pending) - count($batch);
        if ($remaining === 0) {
            $gmail->update(['settings' => [...($gmail->settings ?? []), 'assistant_synced_at' => now()->toIso8601String(), 'assistant_query' => md5(self::QUERY)]]);
        }
        IntegrationLog::record('gmail', 'assistant', true, 'Read '.count($batch)." conversations, wrote {$drafted} reply drafts.");

        return ['read' => count($batch), 'remaining' => $remaining, 'drafted' => $drafted, 'interviews' => $interviews];
    }

    private function syncThread(Integration $gmail, string $id): void
    {
        $t = $this->google->get($gmail, self::API."/threads/{$id}", ['format' => 'full'], 'assistant', log: false);
        $messages = $t['messages'] ?? [];
        if (! $messages) {
            return;
        }
        $subject = self::header($messages[0], 'subject') ?? '(no subject)';
        $thread = EmailThread::firstOrCreate(['thread_id' => $id], ['subject' => Str::limit($subject, 250)]);

        foreach ($messages as $m) {
            [$name, $email] = self::address(self::header($m, 'from') ?? '');
            EmailMessage::updateOrCreate(['message_id' => $m['id']], [
                'email_thread_id' => $thread->id,
                'rfc_message_id' => Str::limit((string) self::header($m, 'message-id'), 490, ''),
                'from_name' => Str::limit($name, 250), 'from_email' => Str::limit($email, 250),
                'to' => self::header($m, 'to'),
                'from_me' => in_array('SENT', $m['labelIds'] ?? [], true) || ($email && strcasecmp($email, (string) $gmail->email) === 0),
                'sent_at' => Carbon::createFromTimestampMs((int) ($m['internalDate'] ?? 0)),
                'body' => Str::limit(self::clean(GmailSync::text($m['payload'] ?? [])), 20000),
            ]);
        }

        $last = end($messages);
        $lastFromMe = (bool) EmailMessage::where('message_id', $last['id'])->value('from_me');
        $update = ['history_id' => $t['historyId'] ?? null, 'last_message_at' => Carbon::createFromTimestampMs((int) ($last['internalDate'] ?? 0)), 'last_from_me' => $lastFromMe];

        // Deleted by the user: keep the marker (so it isn't read again), skip the AI.
        if ($thread->deleted_at) {
            $thread->update($update);

            return;
        }
        // The AI reads the conversation again only when it has a new message.
        if ($thread->analyzed_message_id !== $last['id']) {
            $update['archived_at'] = null; // a new message brings an archived conversation back to the inbox
            if (! $lastFromMe) {
                $update['seen_at'] = null; // their new message: highlighted, and in the bell, until opened
            }
            $rows = $thread->messages()->get()->map->only(['from_me', 'from_name', 'from_email', 'sent_at', 'body'])->all();
            $a = $this->ai->analyze($subject, $rows);
            $update += [
                'relevant' => $a['relevant'], 'category' => $a['category'], 'sender_name' => $a['sender_name'], 'sender_email' => $a['sender_email'],
                'company' => $a['company'], 'position' => $a['position'], 'summary' => $a['summary'], 'requested_action' => $a['requested_action'],
                'interview_date' => $a['interview_date'], 'interview_time' => $a['interview_time'],
                'meeting_link' => $a['meeting_link'] && preg_match('#^https?://#', $a['meeting_link']) ? Str::limit($a['meeting_link'], 2040, '') : null,
                'deadline' => $a['deadline'],
                'needs_reply' => $a['relevant'] && $a['needs_reply'] && ! $lastFromMe,
                'analyzed_message_id' => $last['id'],
            ];
            if (! $update['needs_reply']) {
                $update += ['draft' => null, 'draft_notes' => null]; // a new message made the old draft stale
            }
        }
        $thread->update($update);

        // Their new message updates (or starts) the application it's about, with a timeline entry.
        if (isset($update['analyzed_message_id']) && $thread->relevant && ! $lastFromMe) {
            $this->track($thread, $last, Carbon::createFromTimestampMs((int) ($last['internalDate'] ?? 0)));
        }

        // Interview invitations, reschedules and cancellations go to the Interview Scheduler.
        // My own reply counts too while an interview waits for an answer (it may accept one of the times).
        if (isset($update['analyzed_message_id']) && $thread->relevant && $thread->category === 'interview' && (! $lastFromMe || self::awaitingMe($thread))) {
            $this->checkInterview($thread);
        }
    }

    private static function awaitingMe(EmailThread $thread): bool
    {
        return Interview::where('email_thread_id', $thread->id)->where('status', 'invited')->exists();
    }

    private function checkInterview(EmailThread $thread): void
    {
        if (AiSettings::on('interview_detection')) {
            app(InterviewScheduler::class)->detect($thread);
        }
    }

    // What each kind of employer email means for the application: [status, timeline title].
    private const TRACK = [
        'confirmation' => ['submitted', 'Application received'],
        'follow_up' => ['under_review', 'Update from the employer'],
        'assessment' => ['assessment', 'Assessment'],
        'interview' => ['interview', 'Interview invitation'],
        'offer' => ['offer', 'Job offer'],
        'rejection' => ['rejected', 'Not selected'],
    ];

    // Status order: an email only moves an application forward (an "update" never undoes an interview).
    private const STAGE = ['submitted' => 0, 'pending' => 1, 'under_review' => 2, 'assessment' => 3, 'interview' => 4, 'offer' => 5];

    /** Link the conversation to its application (found by the link, or company and position; else made), and log the email. */
    public function track(EmailThread $thread, array $message, Carbon $at): void
    {
        [$status, $title] = self::TRACK[$thread->category] ?? [null, null];
        if (! $status) {
            return; // not about an application
        }
        // Already on a timeline (the Applications sync read it): just link the conversation to that application.
        if ($logged = \App\Models\ApplicationEvent::where('gmail_message_id', $message['id'])->value('application_id')) {
            $thread->update(['application_id' => $thread->application_id ?? $logged]);

            return;
        }
        $app = $thread->application_id ? Application::find($thread->application_id) : null;
        $app ??= $thread->company ? Application::whereNull('archived_at')->whereRaw('lower(company) = ?', [Str::lower(trim($thread->company))])
            ->when($thread->position, fn ($q) => $q->whereRaw('lower(position) = ?', [Str::lower(trim($thread->position))]))
            ->latest('id')->first() : null;

        if (! $app) {
            if (! $thread->company) {
                return; // no company to file it under
            }
            $app = Application::create([
                'company' => Str::limit($thread->company, 250), 'position' => Str::limit($thread->position ?: 'Position not stated', 250),
                'recruiter_name' => $thread->sender_name, 'recruiter_email' => $thread->sender_email,
                'method' => 'email', 'source' => 'gmail', 'status' => $status, 'applied_at' => $at->toDateString(),
            ]);
        } else {
            $terminal = in_array($status, ['offer', 'rejected'], true);
            $forward = (self::STAGE[$status] ?? -1) > (self::STAGE[$app->status] ?? 99);
            $app->update([
                // The user's own "declined" stays; otherwise an offer / rejection always counts, the rest only move forward.
                'status' => $app->status !== 'declined' && ($terminal || $forward) ? $status : $app->status,
                'recruiter_email' => $app->recruiter_email ?? $thread->sender_email,
                'seen_at' => null, // highlighted in Applications until opened
            ]);
        }
        $app->log($status, $title, $thread->summary, $at, ['id' => $message['id'], 'thread' => $thread->thread_id, 'subject' => $thread->subject, 'from' => $thread->sender_email]);
        $thread->update(['application_id' => $app->id]);
    }

    // E. Automatic handling: write a reply ahead for conversations that need one (the user still approves it).
    private function autoDraft(): int
    {
        if (! AiSettings::on('auto_drafts')) {
            return 0; // turned off in AI Settings: drafts are written only when the user asks
        }
        $threads = EmailThread::shown()->where('needs_reply', true)->whereNull('draft')->latest('last_message_at')->limit(self::AUTO_DRAFTS)->get();
        foreach ($threads as $thread) {
            // Interview invitations: accept a time that's free in the calendar, or ask for another.
            $this->writeDraft($thread, $thread->category === 'interview' ? app(InterviewScheduler::class)->replyHint($thread) : null);
        }

        return $threads->count();
    }

    public function writeDraft(EmailThread $thread, ?string $instruction = null): EmailThread
    {
        $rows = $thread->messages()->get()->map->only(['from_me', 'from_name', 'from_email', 'sent_at', 'body'])->all();
        $r = $this->ai->reply($thread->subject ?? '', $rows, self::me(), $instruction);
        $thread->update(['draft' => $r['reply'], 'draft_notes' => $r['to_fill']]);

        return $thread;
    }

    /** Save the reply as a Gmail draft in the same conversation (updates the earlier one). */
    public function saveGmailDraft(EmailThread $thread, string $body): EmailThread
    {
        $gmail = $this->canSend();
        $message = ['raw' => $this->raw($gmail, $thread, $body), 'threadId' => $thread->thread_id];
        if ($thread->gmail_draft_id) {
            try {
                $this->google->send($gmail, 'put', self::API."/drafts/{$thread->gmail_draft_id}", ['message' => $message], 'draft');
            } catch (HttpException) {
                $thread->gmail_draft_id = null; // deleted in Gmail: make a new one
            }
        }
        if (! $thread->gmail_draft_id) {
            $thread->gmail_draft_id = $this->google->send($gmail, 'post', self::API.'/drafts', ['message' => $message], 'draft')['id'] ?? null;
        }
        $thread->update(['draft' => $body, 'gmail_draft_id' => $thread->gmail_draft_id]);

        return $thread;
    }

    /** Send the reply in the conversation. Only ever called when the user presses Send. */
    public function send(EmailThread $thread, string $body): EmailThread
    {
        $gmail = $this->canSend();
        $sent = $this->google->send($gmail, 'post', self::API.'/messages/send', ['raw' => $this->raw($gmail, $thread, $body), 'threadId' => $thread->thread_id], 'send');
        if ($thread->gmail_draft_id) {
            try {
                $this->google->send($gmail, 'delete', self::API."/drafts/{$thread->gmail_draft_id}", [], 'draft');
            } catch (HttpException) {
                // already gone
            }
        }
        EmailMessage::create([
            'email_thread_id' => $thread->id, 'message_id' => $sent['id'] ?? Str::uuid(), 'from_me' => true,
            'from_email' => $gmail->email, 'to' => $thread->sender_email, 'sent_at' => now(), 'body' => $body,
        ]);
        $thread->update(['needs_reply' => false, 'draft' => null, 'draft_notes' => null, 'gmail_draft_id' => null, 'last_message_at' => now(), 'analyzed_message_id' => $sent['id'] ?? null, 'last_from_me' => true, 'seen_at' => now()]);
        if (self::awaitingMe($thread)) {
            try {
                $this->checkInterview($thread); // e.g. "I can do Tuesday 10 AM" confirms that time
            } catch (\Throwable $e) {
                report($e); // the email is already sent: don't show it as failed
            }
        }

        return $thread;
    }

    private function canSend(): Integration
    {
        $gmail = GmailSync::gmail();
        abort_unless(in_array(self::COMPOSE, $gmail->scopes ?? [], true), 409, 'To save drafts and send replies, reconnect Gmail in Integrations and allow “Manage drafts and send emails”.');

        return $gmail;
    }

    // An RFC 2822 reply, threaded under the latest message, base64url encoded for the Gmail API.
    private function raw(Integration $gmail, EmailThread $thread, string $body): string
    {
        $theirs = $thread->messages()->where('from_me', false)->get();
        $to = $thread->sender_email ?: $theirs->last()?->from_email;
        abort_unless($to, 422, 'There is no employer address to reply to in this conversation.');
        $subject = Str::startsWith(Str::lower((string) $thread->subject), 're:') ? $thread->subject : 'Re: '.$thread->subject;
        $ids = $thread->messages()->whereNotNull('rfc_message_id')->where('rfc_message_id', '!=', '')->pluck('rfc_message_id');

        return self::mime($gmail->email, $to, $subject, $body, ['In-Reply-To' => $ids->last(), 'References' => $ids->implode(' ') ?: null]);
    }

    /**
     * An email for the Gmail API (base64url RFC 2822): plain text, plus an optional attachment
     * ['name', 'mime', 'contents'].
     */
    public static function mime(string $from, string $to, string $subject, string $body, array $headers = [], ?array $attachment = null): string
    {
        $text = "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n".chunk_split(base64_encode($body));
        $boundary = 'th_'.Str::random(24);
        $headers = array_filter([
            'From' => $from,
            'To' => $to,
            'Subject' => '=?UTF-8?B?'.base64_encode($subject).'?=',
            ...$headers,
            'MIME-Version' => '1.0',
        ]);
        $head = collect($headers)->map(fn ($v, $k) => "{$k}: {$v}")->implode("\r\n");

        if (! $attachment) {
            $mime = "{$head}\r\n{$text}";
        } else {
            $name = '=?UTF-8?B?'.base64_encode($attachment['name']).'?=';
            $mime = "{$head}\r\nContent-Type: multipart/mixed; boundary=\"{$boundary}\"\r\n\r\n"
                ."--{$boundary}\r\n{$text}\r\n"
                ."--{$boundary}\r\nContent-Type: {$attachment['mime']}; name=\"{$name}\"\r\nContent-Disposition: attachment; filename=\"{$name}\"\r\n"
                ."Content-Transfer-Encoding: base64\r\n\r\n".chunk_split(base64_encode($attachment['contents']))."\r\n"
                ."--{$boundary}--";
        }

        return rtrim(strtr(base64_encode($mime), '+/', '-_'), '=');
    }

    // ---- New email: applying to a job by email (AI writes it, the user approves and sends) ----

    /** The AI's application email for a job, from the user's resume. */
    public function composeApplication(array $job, ?Resume $resume, ?string $instruction, array $links = []): array
    {
        return $this->ai->application($job + ['attachment' => $resume?->file_name], self::me($links), $resume?->data ?? Profile::current()->data, $instruction);
    }

    /** "acme.com.ph" → "Acme" when the user leaves the company blank; free email providers say nothing about it. */
    public static function companyFromEmail(string $email): string
    {
        $domain = Str::lower(Str::after($email, '@'));
        $name = explode('.', $domain)[0];

        return in_array($name, ['gmail', 'googlemail', 'yahoo', 'ymail', 'outlook', 'hotmail', 'live', 'icloud', 'proton', 'protonmail', 'aol'], true)
            ? 'Company not stated' : Str::headline($name);
    }

    /** Save the new email as a Gmail draft, or send it. Sending also tracks it in Applications. */
    public function sendApplication(array $email, ?Resume $resume, bool $send): array
    {
        $gmail = $this->canSend();
        $attachment = null;
        if ($resume) {
            abort_unless($resume->file_path && Storage::disk('local')->exists($resume->file_path), 422, 'That resume has no file to attach. Upload it in My Resume.');
            abort_if($resume->file_size > 5 * 1024 * 1024, 422, 'The resume file is over 5 MB; attach a smaller file.');
            $attachment = ['name' => $resume->file_name, 'mime' => $resume->mime_type ?: 'application/octet-stream', 'contents' => Storage::disk('local')->get($resume->file_path)];
        }
        $raw = self::mime($gmail->email, $email['to'], $email['subject'], $email['body'], [], $attachment);

        if (! $send) {
            $draft = $this->google->send($gmail, 'post', self::API.'/drafts', ['message' => ['raw' => $raw]], 'draft');

            return ['draft_id' => $draft['id'] ?? null];
        }

        $sent = $this->google->send($gmail, 'post', self::API.'/messages/send', ['raw' => $raw], 'send');
        $thread = EmailThread::firstOrCreate(['thread_id' => $sent['threadId'] ?? Str::uuid()], [
            'subject' => Str::limit($email['subject'], 250), 'relevant' => true, 'category' => 'confirmation',
            'sender_email' => $email['to'], 'company' => $email['company'], 'position' => $email['job_title'],
            'summary' => "You applied for {$email['job_title']} by email.", 'last_message_at' => now(), 'analyzed_message_id' => $sent['id'] ?? null,
            'last_from_me' => true, 'seen_at' => now(),
        ]);
        $thread->messages()->create([
            'message_id' => $sent['id'] ?? Str::uuid(), 'from_me' => true, 'from_email' => $gmail->email, 'to' => $email['to'],
            'sent_at' => now(), 'body' => $email['body'],
        ]);
        $app = Application::create([
            'company' => $email['company'], 'position' => $email['job_title'], 'job_description' => $email['job_description'],
            'recruiter_email' => $email['to'], 'applied_at' => now()->toDateString(), 'method' => 'email', 'source' => 'manual',
            'status' => 'submitted', 'resume_id' => $resume?->id, 'cover_letter' => $email['body'], 'seen_at' => now(),
        ]);
        $app->log('submitted', 'Application sent by email', "Sent to {$email['to']} from Gmail Assistant.", now(), ['id' => $sent['id'] ?? null, 'thread' => $thread->thread_id, 'subject' => $email['subject'], 'from' => $gmail->email]);
        $thread->update(['application_id' => $app->id]);

        return ['thread_id' => $thread->id, 'application_id' => $app->id];
    }

    // $links: which profile links go in the signature (portfolio, github, linkedin), when the profile has them.
    private static function me(array $links = []): array
    {
        $p = Profile::current()->data['personal'];
        $user = Auth::user();

        return ['name' => $p['full_name'] ?: $user?->name, 'email' => $p['email'] ?: $user?->email, 'phone' => $p['phone'] ?: null]
            + collect(array_intersect_key($p, array_flip($links)))->filter()->all();
    }

    private static function header(array $message, string $name): ?string
    {
        foreach ($message['payload']['headers'] ?? [] as $h) {
            if (strcasecmp($h['name'], $name) === 0) {
                return $h['value'];
            }
        }

        return null;
    }

    // "Name <a@b.c>" → [Name, a@b.c]
    private static function address(string $from): array
    {
        if (preg_match('/^\s*"?([^"<]*?)"?\s*<([^>]+)>/', $from, $m)) {
            return [trim($m[1]) ?: $m[2], strtolower(trim($m[2]))];
        }

        return [trim($from), strtolower(trim($from))];
    }

    // Drop the quoted earlier messages ("On … wrote:") so each message shows only what is new.
    private static function clean(string $text): string
    {
        $text = preg_split('/\n\s*On .{3,300}?wrote:\s*\n/s', $text)[0];

        return trim(preg_replace("/(\n\s*>.*)+$/", '', $text));
    }
}
