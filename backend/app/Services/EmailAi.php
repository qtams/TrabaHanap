<?php

namespace App\Services;

use App\Models\EmailThread;

/** Claude calls for the Gmail Assistant: read a conversation (cheap model), write a reply (main model). */
class EmailAi extends ClaudeService
{
    /** $messages: [{from_me, from_name, from_email, sent_at, body}], oldest first. */
    public function analyze(string $subject, array $messages): array
    {
        return $this->ask(
            system: <<<'TXT'
                You read an email conversation of a job seeker in the Philippines and decide whether it is a real conversation with an employer or recruiter about the job seeker's own application or a job they could get.
                relevant: true for messages from a company, HR or a recruiter (including through Indeed or JobStreet messaging) about the user's application, interview, assessment, offer or a job they are being considered for. False for job alerts, newsletters, marketing, courses, events, automated job-board notices with nothing to act on, and anything unrelated to work.
                category: interview (invitation or scheduling), confirmation (application received / acknowledged), assessment (test, exam, assignment), follow_up (the employer asks for or gives an update, documents, or more information), rejection, offer, other.
                sender_name / sender_email: the employer-side person or address in the latest message from them.
                summary: the main message in one or two plain sentences. requested_action: what the user is asked to do, if anything.
                interview_date / interview_time / meeting_link / deadline: only as written in the emails, else empty. Never guess.
                needs_reply: true only if the latest message is from the employer side and expects an answer from the user (a question, a request to confirm, choose a schedule, or send something). False if the user already replied after it, or it is a notice that needs no answer.
                TXT,
            content: [['type' => 'text', 'text' => self::conversation($subject, $messages)."\n\nRead this conversation."]],
            schema: self::object([
                'relevant' => ['type' => 'boolean'],
                'category' => ['type' => 'string', 'enum' => EmailThread::CATEGORIES],
                'sender_name' => self::NSTR,
                'sender_email' => self::NSTR,
                'company' => self::NSTR,
                'position' => self::NSTR,
                'summary' => self::STR,
                'requested_action' => self::NSTR,
                'interview_date' => self::NSTR,
                'interview_time' => self::NSTR,
                'meeting_link' => self::NSTR,
                'deadline' => self::NSTR,
                'needs_reply' => ['type' => 'boolean'],
            ]),
            effort: 'low',
            model: config('services.anthropic.email_model'),
        );
    }

    /** A reply from the job seeker. $me: name, email, phone. $instruction: what the user wants it to say. */
    public function reply(string $subject, array $messages, array $me, ?string $instruction = null): array
    {
        $about = self::about($me);

        return $this->ask(
            system: <<<'TXT'
                You write an email reply for a job seeker in the Philippines, answering the latest message from the employer or recruiter in the conversation.
                Polite, warm, professional and short (usually 60-150 words), in the language of the conversation. Answer what was asked; confirm details (date, time, link) by repeating them exactly as written.
                Never invent facts: availability, salary, years of experience, documents, or anything else the user hasn't stated. The email must be ready to send: never write placeholders or square brackets. Where a fact isn't known, leave it out or say it in general words (e.g. "I'm available at your convenience", "I'll prepare the documents you need"), and list what you left out in to_fill.
                Sign with the user's name, phone and any links given in <me>. Output only the reply body (no subject line).
                TXT,
            content: [['type' => 'text', 'text' => "<me>\n{$about}\n</me>\n\n".self::conversation($subject, $messages)
                .($instruction ? "\n\n<my_instruction>\n{$instruction}\n</my_instruction>" : '')."\n\nWrite my reply."]],
            schema: self::object(['reply' => self::STR, 'to_fill' => self::STRS]),
            effort: 'low',
        );
    }

    /**
     * A new email applying for a job (the resume goes along as an attachment).
     * $job: company, job_title, job_description. $background: the resume's or profile's data.
     */
    public function application(array $job, array $me, array $background, ?string $instruction = null): array
    {
        $about = self::about($me);

        return $this->ask(
            system: <<<'TXT'
                You write an email in which a job seeker in the Philippines applies for a job; their resume is attached.
                subject: short and clear, e.g. "Application for <job title> – <full name>".
                body: polite and professional, about 120-200 words: the role they apply for, two or three real points from their background that match the job description, a note that the resume is attached (only if <attachment> says one is), and availability for an interview. Sign with their name, phone and every link given in <me> (portfolio, GitHub, LinkedIn), one per line.
                Use only facts from the background: never invent experience, numbers, skills, employers or dates. The email must be ready to send: never write placeholders or square brackets. If the company isn't given, write to "the hiring team" without naming one. Where a fact would help but isn't there, leave it out and list it in to_fill.
                TXT,
            content: [['type' => 'text', 'text' => "<me>\n{$about}\n</me>\n\n<background>\n".json_encode($background, JSON_PRETTY_PRINT)."\n</background>\n\n"
                ."<attachment>".($job['attachment'] ?? 'none')."</attachment>\n\n"
                ."<job company=\"".htmlspecialchars((string) ($job['company'] ?? ''))."\" title=\"".htmlspecialchars((string) $job['job_title'])."\">\n".mb_substr((string) ($job['job_description'] ?? ''), 0, 15000)."\n</job>"
                .($instruction ? "\n\n<my_instruction>\n{$instruction}\n</my_instruction>" : '')."\n\nWrite my application email."]],
            schema: self::object(['subject' => self::STR, 'body' => self::STR, 'to_fill' => self::STRS]),
            effort: 'low',
        );
    }

    /** Interview details from an invitation conversation (cheap model). Times as written, never guessed. */
    public function interview(string $subject, array $messages): array
    {
        $today = now('Asia/Manila')->format('l, Y-m-d');

        return $this->ask(
            system: <<<TXT
                You read an email conversation between a job seeker in the Philippines and an employer about an interview. Today is {$today}.
                kind: invitation (they invite the user and offer several times to choose from, or ask for availability), scheduled (a single time is set: the employer set it, e.g. a meeting invite, or my latest message accepted one of their offered times), reschedule (they move an interview already set), cancellation (they cancel it), none (no interview is being arranged).
                slots: for scheduled, only the one set time; otherwise every date and time the employer offers, as date YYYY-MM-DD and time HH:MM (24-hour). Resolve "Monday" or "Nov 20" against today (the next such day). Leave out a slot whose date or time isn't written; never guess.
                timezone: IANA name if stated (e.g. Asia/Manila, Asia/Singapore); null if not stated.
                type: video (Zoom, Meet, Teams), phone, onsite (an office address), assessment (test or exam), other.
                duration_minutes: as written, else 60.
                interviewer: who will interview the user, if named. recruiter_email: the employer-side sender's address.
                Every other field: only as written in the emails, else null.
                TXT,
            content: [['type' => 'text', 'text' => self::conversation($subject, $messages)."\n\nRead the interview details."]],
            schema: self::object([
                'kind' => ['type' => 'string', 'enum' => ['invitation', 'scheduled', 'reschedule', 'cancellation', 'none']],
                'company' => self::NSTR,
                'position' => self::NSTR,
                'interviewer' => self::NSTR,
                'recruiter_email' => self::NSTR,
                'type' => ['type' => 'string', 'enum' => \App\Models\Interview::TYPES],
                'meeting_link' => self::NSTR,
                'location' => self::NSTR,
                'timezone' => self::NSTR,
                'duration_minutes' => ['type' => 'integer'],
                'slots' => ['type' => 'array', 'items' => self::object(['date' => self::STR, 'time' => self::STR])],
            ]),
            effort: 'low',
            model: config('services.anthropic.email_model'),
        );
    }

    /** Preparation notes for an interview, from the job description, the emails and the user's own background. */
    public function prep(array $interview, ?string $jobDescription, array $background, string $conversation): array
    {
        return $this->ask(
            system: <<<'TXT'
                You help a job seeker in the Philippines prepare for a job interview.
                company_background: what the job description and emails say about the company, in 2-4 plain sentences. Don't add facts from memory that you aren't sure of; if little is known, say so.
                research: 3-5 specific things to look up before the interview (e.g. the company's website, recent news, products, the team).
                job_focus: 3-6 short points on what this role needs most, from the job description.
                questions: 6-8 likely interview questions for this role (common ones and role-specific ones). answer: a short suggested answer in the user's voice, built only from their real background. Never invent experience, numbers, employers or skills; where a fact is missing, write a placeholder in square brackets, e.g. [an example from your last job].
                TXT,
            content: [['type' => 'text', 'text' => '<interview>'.json_encode($interview)."</interview>\n\n<job_description>\n".mb_substr((string) $jobDescription, 0, 12000)
                ."\n</job_description>\n\n<my_background>\n".json_encode($background)."\n</my_background>\n\n{$conversation}\n\nWrite my preparation notes."]],
            schema: self::object([
                'company_background' => self::STR,
                'research' => self::STRS,
                'job_focus' => self::STRS,
                'questions' => ['type' => 'array', 'items' => self::object(['question' => self::STR, 'answer' => self::STR])],
            ]),
            effort: 'low',
        );
    }

    /** Company research from the web for interview prep. Returns {text, sources}. */
    public function company(string $company, ?string $position, ?string $website): array
    {
        return $this->searchWeb(
            system: <<<'TXT'
                You research a company for a job seeker in the Philippines who has an interview there.
                Search the web, then write short notes in these sections, each starting with a line "## <heading>":
                ## Overview (what the company does, size, where it operates, Philippine presence if any)
                ## Products and customers
                ## Recent news (last 12 months; with month and year)
                ## Culture and values (from the company's own pages or employee reviews; say which)
                ## Smart questions to ask the interviewer (3-5, based on what you found)
                Use "- " bullets, plain sentences, no other markdown. Only state what your search results support.
                If several companies share the name, say which one you chose and why. If you find little, say so plainly instead of guessing.
                TXT,
            prompt: "Company: {$company}".($position ? "\nRole I'm interviewing for: {$position}" : '').($website ? "\nCompany email domain or website: {$website}" : ''),
        );
    }

    /** The conversation as the AI reads it (for callers outside this class). */
    public static function transcript(string $subject, array $messages): string
    {
        return self::conversation($subject, $messages);
    }

    // The user's signature details: name, email, phone and the links they chose (portfolio, GitHub, LinkedIn).
    private static function about(array $me): string
    {
        return collect([
            'Name' => $me['name'] ?? null, 'Email' => $me['email'] ?? null, 'Phone' => $me['phone'] ?? null,
            'Portfolio' => $me['portfolio'] ?? null, 'GitHub' => $me['github'] ?? null, 'LinkedIn' => $me['linkedin'] ?? null,
        ])->filter()->map(fn ($v, $k) => "{$k}: {$v}")->implode("\n");
    }

    // The last few messages, oldest first, each marked as mine or theirs.
    private static function conversation(string $subject, array $messages): string
    {
        $parts = collect($messages)->take(-5)->map(fn ($m) => sprintf(
            "<message from=\"%s\" date=\"%s\">\n%s\n</message>",
            $m['from_me'] ? 'me' : trim(($m['from_name'] ?? '').' <'.($m['from_email'] ?? '').'>'),
            $m['sent_at'],
            mb_substr($m['body'] ?? '', 0, 4000),
        ));

        return "<conversation subject=\"".htmlspecialchars($subject)."\">\n".$parts->implode("\n")."\n</conversation>";
    }
}
