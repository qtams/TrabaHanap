<?php

namespace App\Services;

/** Claude call for Applications: what a job email from JobStreet / Indeed means for an application. */
class ApplicationAi extends ClaudeService
{
    public const KINDS = ['submitted', 'viewed', 'under_review', 'assessment', 'interview', 'offer', 'rejected', 'closed', 'not_application'];

    /** $email: subject, from, date, body (plain text). */
    public function readEmail(array $email): array
    {
        return $this->ask(
            system: <<<'TXT'
                You read one email from a job platform (JobStreet, Indeed) or sent directly by an employer or recruiter, for a job seeker tracking their applications.
                Only emails about the user's own application count. Marketing, school or event invitations, newsletters, and job ads are not_application.
                kind:
                - submitted: confirms the user applied / the application was sent or received.
                - viewed: the employer viewed or opened the application.
                - under_review: shortlisted, being reviewed, or moved forward without an interview yet.
                - assessment: a test, exam, or assignment to complete.
                - interview: an invitation to or scheduling of an interview.
                - offer: a job offer.
                - rejected: not moving forward / unsuccessful.
                - closed: the job the user applied to has closed or expired (not a rejection).
                - not_application: anything else, e.g. job recommendations or alerts ("could be a match", "jobs for you"), newsletters, account emails.
                company and position: exactly as the email states them (use the job title as written). Empty when not_application.
                summary: one short plain sentence for a timeline, e.g. "JobStreet confirmed your application was submitted."
                Use only what the email says; never guess a reference number, date or recruiter.
                interview_at: the interview date and time as ISO 8601 if the email states it, else empty.
                location: the job's location (city or "Remote") if the email states it.
                job_url: the link in the email that opens the job posting or the application (e.g. "View job"), copied exactly; empty if there is none. Never an unsubscribe, settings or logo link.
                platform: jobstreet or indeed for those sites; email when an employer or recruiter wrote directly.
                TXT,
            content: [['type' => 'text', 'text' => "<email>\nFrom: {$email['from']}\nDate: {$email['date']}\nSubject: {$email['subject']}\n\n{$email['body']}\n</email>\n\nWhat does this email mean for my applications?"]],
            schema: self::object([
                'kind' => ['type' => 'string', 'enum' => self::KINDS],
                'company' => self::STR,
                'position' => self::STR,
                'location' => self::NSTR,
                'platform' => ['type' => 'string', 'enum' => ['jobstreet', 'indeed', 'company_site', 'email', 'other']],
                'reference_number' => self::NSTR,
                'recruiter_name' => self::NSTR,
                'recruiter_email' => self::NSTR,
                'interview_at' => self::NSTR,
                'job_url' => self::NSTR,
                'summary' => self::STR,
            ]),
            effort: 'low',
            model: config('services.anthropic.email_model'), // simple, high-volume: a cheaper model
        );
    }
}
