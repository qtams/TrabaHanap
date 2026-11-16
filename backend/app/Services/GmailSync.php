<?php

namespace App\Services;

use App\Models\Application;
use App\Models\GmailMessage;
use App\Models\Integration;
use App\Models\IntegrationLog;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Applications from Gmail: finds JobStreet / Indeed emails, has Claude read each new one once, and
 * creates or updates the matching application with a timeline entry linked to the email.
 */
class GmailSync
{
    private const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';

    // JobStreet / Indeed emails, plus emails from employers about an application, interview or offer.
    // Left out before any AI call (to save tokens): job alerts, "job has closed" notices, promotions and social.
    public const QUERY = '((from:jobstreet.com OR from:indeed.com OR from:indeedemail.com)'
        .' OR subject:(interview OR "job offer" OR "offer letter" OR "your application" OR "application for" OR "application received"'
        .' OR "application status" OR applying OR applied OR assessment OR shortlisted OR "exam schedule"))'
        .' -"could be a match" -"jobs for you" -"new jobs" -"job alert" -"recommended jobs"'
        .' -subject:"has closed" -subject:"has expired" -subject:"no longer accepting"'
        .' -category:promotions -category:social -in:sent -in:chats';

    public const BATCH = 10; // emails read per request (one AI call each)

    private const STATUS = [
        'submitted' => 'submitted', 'viewed' => 'under_review', 'under_review' => 'under_review', 'assessment' => 'assessment',
        'interview' => 'interview', 'offer' => 'offer', 'rejected' => 'rejected',
    ];

    public const TITLES = [
        'submitted' => 'Application submitted', 'viewed' => 'Application viewed', 'under_review' => 'Under review',
        'assessment' => 'Assessment', 'interview' => 'Interview invitation', 'offer' => 'Job offer',
        'rejected' => 'Not selected',
    ];

    public function __construct(private Google $google, private ApplicationAi $ai) {}

    public static function gmail(): Integration
    {
        return Integration::where('service', 'gmail')->first()
            ?? throw new HttpException(409, 'Connect Gmail in Integrations first.');
    }

    /** Ids of job emails not read yet, oldest first. First sync: the last 90 days. */
    public function pending(Integration $gmail): array
    {
        // A changed search looks back 90 days once more (already-read emails are still skipped).
        $sameQuery = ($gmail->settings['sync_query'] ?? null) === md5(self::QUERY);
        $since = ($sameQuery && $gmail->last_synced_at ? $gmail->last_synced_at : now()->subDays(90))->copy()->subDay(); // a day of overlap
        $ids = [];
        $page = null;
        do {
            $res = $this->google->get($gmail, self::API, array_filter(['q' => self::QUERY.' after:'.$since->timestamp, 'maxResults' => 500, 'pageToken' => $page]), 'sync', log: false);
            array_push($ids, ...array_column($res['messages'] ?? [], 'id'));
            $page = $res['nextPageToken'] ?? null;
        } while ($page && count($ids) < 2000);

        $read = GmailMessage::whereIn('message_id', $ids)->pluck('message_id')->all();

        return array_values(array_reverse(array_diff($ids, $read))); // Gmail lists newest first
    }

    /** Read the next batch. Returns counts for the progress bar. */
    public function run(): array
    {
        $gmail = self::gmail();
        $pending = $this->pending($gmail);
        $created = $updated = 0;

        foreach (array_slice($pending, 0, self::BATCH) as $id) {
            $email = $this->fetch($gmail, $id);
            $result = $this->ai->readEmail($email);
            // "Job closed" notices are ignored (the user doesn't track them), like non-application emails.
            $app = in_array($result['kind'], ['not_application', 'closed'], true) ? null : $this->apply($result, $email, $created, $updated);
            GmailMessage::create(['message_id' => $id, 'kind' => $result['kind'], 'application_id' => $app?->id]);
        }

        $remaining = max(0, count($pending) - self::BATCH);
        if ($remaining === 0) {
            $gmail->update(['last_synced_at' => now(), 'settings' => [...($gmail->settings ?? []), 'sync_query' => md5(self::QUERY)]]);
        }
        IntegrationLog::record('gmail', 'sync', true, 'Read '.min(count($pending), self::BATCH)." emails: {$created} new, {$updated} updated applications.");

        return ['read' => min(count($pending), self::BATCH), 'remaining' => $remaining, 'created' => $created, 'updated' => $updated];
    }

    private function apply(array $r, array $email, int &$created, int &$updated): ?Application
    {
        if (! $r['company'] || ! $r['position']) {
            return null;
        }
        $app = $this->match($r);
        $at = $email['at'];

        if (! $app) {
            $app = Application::create([
                'company' => Str::limit($r['company'], 250), 'position' => Str::limit($r['position'], 250), 'location' => $r['location'],
                'posting_url' => self::jobLink($email['links'], $r['position']) ?? self::url($r['job_url']),
                'method' => $r['platform'], 'source' => 'gmail', 'status' => self::STATUS[$r['kind']],
                'applied_at' => $at->toDateString(), 'reference_number' => $r['reference_number'],
                'recruiter_name' => $r['recruiter_name'], 'recruiter_email' => $r['recruiter_email'],
            ]);
            $created++;
        } else {
            // Emails are read oldest first, so the newest one sets the status.
            $app->update(array_filter([
                // A status the user set by hand to declined stays; emails don't undo their choice.
                'status' => $app->status === 'declined' ? null : self::STATUS[$r['kind']],
                'location' => $app->location ?? $r['location'],
                'posting_url' => $app->posting_url ?? self::jobLink($email['links'], $r['position']) ?? self::url($r['job_url']),
                'reference_number' => $app->reference_number ?? $r['reference_number'],
                'recruiter_name' => $app->recruiter_name ?? $r['recruiter_name'],
                'recruiter_email' => $app->recruiter_email ?? $r['recruiter_email'],
                'applied_at' => $r['kind'] === 'submitted' && ! $app->applied_at ? $at->toDateString() : null,
            ]));
            $app->update(['seen_at' => null]); // a new email about it: highlighted until opened
            $updated++;
        }

        $detail = $r['summary'].($r['interview_at'] ? ' Interview: '.Carbon::parse($r['interview_at'])->format('M j, Y g:i A').'.' : '');
        if (! \App\Models\ApplicationEvent::where('gmail_message_id', $email['id'] ?? null)->exists()) { // Gmail Assistant may have logged it already
            $app->log($r['kind'], self::TITLES[$r['kind']], $detail, $at, $email);
        }

        return $app;
    }

    // Only a real http(s) link fits the posting_url column.
    private static function url(?string $url): ?string
    {
        return $url && preg_match('#^https?://#i', $url) && strlen($url) <= 2048 ? $url : null;
    }

    /**
     * The job posting's own link, found without AI: the first link right after the job title in the
     * email (JobStreet's job card), followed through the email's click-tracking redirects to
     * https://ph.jobstreet.com/job/<id>. Indeed's link carries the employer's page in its `next` value.
     */
    public static function jobLink(string $text, string $position): ?string
    {
        // Best: a link written right after the title ("Title [https://…]" / "Title (https://…)"): the job card.
        // Else: the first links after the title's first mention.
        $title = preg_quote(trim($position), '#');
        preg_match_all("#{$title}\s*[\[(]\s*(https?://[^\s\"'<>()\[\]]+)#i", $text, $card);
        $at = stripos($text, $position);
        preg_match_all('#https?://[^\s"\'<>()\[\]]+#i', $at === false ? '' : substr($text, $at, 800), $near);
        $links = array_values(array_unique([...$card[1], ...array_slice($near[0], 0, 3)]));

        foreach (array_slice($links, 0, 5) as $link) {
            if (preg_match('#indeed\.com/.*[?&]next=([^&]+)#i', $link, $next)) {
                return self::url(urldecode($next[1]));
            }
            $final = self::follow($link);
            if (preg_match('#^https://([a-z]+\.)?jobstreet\.com/job/\d+#i', $final, $job)) {
                return $job[0]; // without the tracking part
            }
            if (preg_match('#^https://([a-z]+\.)?indeed\.com/(m/)?viewjob\?jk=[\w]+#i', $final, $job)) {
                return $job[0];
            }
        }

        return null;
    }

    // Where a tracking link ends up (a few redirects at most); the link itself when it can't be followed.
    private static function follow(string $url): string
    {
        try {
            for ($hop = 0; $hop < 5; $hop++) {
                $location = Http::withoutRedirecting()->timeout(8)->get($url)->header('Location');
                if (! $location) {
                    break;
                }
                $url = str_starts_with($location, 'http') ? $location : 'https://'.parse_url($url, PHP_URL_HOST).$location;
            }
        } catch (\Throwable) {
            // unreachable: keep what we have
        }

        return $url;
    }

    /** Fill in job links for applications from Gmail that have none yet (reads their first email; no AI). */
    public function fillLinks(int $limit = 200): int
    {
        $gmail = self::gmail();
        $filled = 0;
        foreach (Application::whereNull('posting_url')->where('source', 'gmail')->limit($limit)->get() as $app) {
            // "Submitted" emails carry the job card link; rejections and "viewed" usually don't, so they go last.
            $emails = $app->events()->whereNotNull('gmail_message_id')->get()->sortBy(fn ($e) => $e->type === 'submitted' ? 0 : 1);
            foreach ($emails->take(3) as $event) {
                try {
                    $m = $this->google->get($gmail, self::API."/{$event->gmail_message_id}", ['format' => 'full'], 'sync', log: false);
                } catch (\Throwable) {
                    continue; // deleted from Gmail
                }
                if ($link = self::jobLink(self::text($m['payload'] ?? [], fromHtml: true), $app->position)) {
                    $app->update(['posting_url' => $link]);
                    $filled++;
                    break;
                }
            }
        }

        return $filled;
    }

    // Same company and position (any letter case). Not by Gmail thread: Gmail threads emails with the
    // same subject, and every JobStreet confirmation has the same one, so a thread can hold many jobs.
    private function match(array $r): ?Application
    {
        return Application::whereRaw('lower(company) = ?', [mb_strtolower(trim($r['company']))])
            ->whereRaw('lower(position) = ?', [mb_strtolower(trim($r['position']))])
            ->latest('id')->first();
    }

    private function fetch(Integration $gmail, string $id): array
    {
        $m = $this->google->get($gmail, self::API."/{$id}", ['format' => 'full'], 'sync', log: false);
        $headers = collect($m['payload']['headers'] ?? [])->mapWithKeys(fn ($h) => [strtolower($h['name']) => $h['value']]);
        $at = Carbon::createFromTimestampMs((int) ($m['internalDate'] ?? now()->getTimestampMs()));

        return [
            'id' => $id, 'thread' => $m['threadId'] ?? $id, 'at' => $at,
            'subject' => Str::limit((string) $headers->get('subject', ''), 300), 'from' => (string) $headers->get('from', ''),
            'date' => $at->toDayDateTimeString(),
            'body' => Str::limit(self::text($m['payload'] ?? []) ?: ($m['snippet'] ?? ''), 6000),
            'links' => self::text($m['payload'] ?? [], fromHtml: true), // for the job link (not sent to the AI)
        ];
    }

    /**
     * Plain text of a message: its text/plain part, else its HTML without tags. $fromHtml: always from
     * the HTML (links stay whole there, written "text (url)"; plain-text parts wrap long links).
     */
    public static function text(array $payload, bool $fromHtml = false): string
    {
        $parts = [];
        $walk = function (array $p) use (&$walk, &$parts) {
            if (isset($p['body']['data'])) {
                $parts[$p['mimeType'] ?? ''][] = base64_decode(strtr($p['body']['data'], '-_', '+/'));
            }
            foreach ($p['parts'] ?? [] as $child) {
                $walk($child);
            }
        };
        $walk($payload);

        if (! empty($parts['text/plain']) && ! ($fromHtml && ! empty($parts['text/html']))) {
            return trim(implode("\n", $parts['text/plain']));
        }
        $html = implode("\n", $parts['text/html'] ?? []);
        $html = preg_replace('#<(style|script)[^>]*>.*?</\1>#si', '', $html);
        // Keep link targets ("View job (https://…)"), so the AI can find the job posting link.
        $html = preg_replace('#<a\s[^>]*href=["\'](https?://[^"\']+)["\'][^>]*>(.*?)</a>#si', '$2 ($1)', $html);

        return trim(preg_replace('/\s+/', ' ', html_entity_decode(strip_tags(str_replace(['<br>', '<br/>', '</p>', '</tr>'], "\n", $html)))));
    }
}
