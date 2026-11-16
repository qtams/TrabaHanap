<?php

namespace Tests\Feature;

use App\Models\Application;
use App\Models\GmailMessage;
use App\Models\Integration;
use App\Models\User;
use App\Services\ApplicationAi;
use App\Services\GmailSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ApplicationTest extends TestCase
{
    use RefreshDatabase;

    private static function message(string $id, string $thread, string $subject, int $ms, string $body): array
    {
        return ['id' => $id, 'threadId' => $thread, 'internalDate' => (string) $ms, 'payload' => [
            'mimeType' => 'multipart/alternative',
            'headers' => [['name' => 'Subject', 'value' => $subject], ['name' => 'From', 'value' => 'JobStreet <noreply@jobstreet.com>']],
            'parts' => [['mimeType' => 'text/plain', 'body' => ['data' => rtrim(strtr(base64_encode($body), '+/', '-_'), '=')]]],
        ]];
    }

    public function test_manual_crud_status_notes_documents_archive(): void
    {
        Storage::fake('local');
        $id = $this->postJson('/api/applications', ['company' => 'ABC Corp', 'position' => 'React Developer', 'applied_at' => '2026-11-10'])
            ->assertCreated()->assertJsonPath('status', 'submitted')->assertJsonPath('events.0.title', 'Application added')->json('id');

        $this->postJson('/api/applications', ['company' => '', 'position' => 'X'])->assertJsonValidationErrors('company');
        $this->patchJson("/api/applications/{$id}", ['status' => 'interview'])->assertJsonPath('events.1.title', 'Status changed to Interview');
        $this->patchJson("/api/applications/{$id}", ['status' => 'nope'])->assertJsonValidationErrors('status');
        $this->patchJson("/api/applications/{$id}", ['status' => 'declined'])->assertJsonPath('status', 'declined');
        $this->patchJson("/api/applications/{$id}", ['status' => 'interview']);
        $this->postJson("/api/applications/{$id}/notes", ['note' => 'Call HR Monday'])->assertJsonPath('events.4.detail', 'Call HR Monday');

        $doc = $this->postJson("/api/applications/{$id}/documents", ['file' => UploadedFile::fake()->create('cert.pdf', 10, 'application/pdf')])->json('documents.0.id');
        $this->get("/api/applications/{$id}/documents/{$doc}")->assertOk();

        $this->patchJson("/api/applications/{$id}", ['starred' => true, 'posting_url' => 'https://ph.jobstreet.com/job/1', 'salary_text' => 'PHP 40,000'])
            ->assertJsonPath('starred', true)->assertJsonPath('posting_url', 'https://ph.jobstreet.com/job/1');
        $this->getJson('/api/applications')->assertJsonPath('counts.interview', 1)->assertJsonCount(1, 'applications')
            ->assertJsonPath('applications.0.email_id', null); // added by hand: no email
        $this->patchJson("/api/applications/{$id}", ['archived' => true]);
        $this->getJson('/api/applications')->assertJsonCount(0, 'applications')->assertJsonPath('archived_count', 1);

        // Another user can't see it.
        Sanctum::actingAs(User::factory()->create());
        $this->getJson("/api/applications/{$id}")->assertNotFound();
    }

    public function test_gmail_sync_creates_and_updates_applications(): void
    {
        $this->postJson('/api/applications/sync')->assertStatus(409); // Gmail not connected

        Integration::create(['service' => 'gmail', 'access_token' => 't', 'expires_at' => now()->addHour()]);
        $day = 86_400_000;
        Http::fake([
            // Newest first, as Gmail lists them.
            'gmail.googleapis.com/gmail/v1/users/me/messages?*' => Http::response(['messages' => [['id' => 'm3'], ['id' => 'm2'], ['id' => 'm1']]]),
            'gmail.googleapis.com/gmail/v1/users/me/messages/m1*' => Http::response(self::message('m1', 't1', 'Your application was successfully submitted', now()->subDays(3)->getTimestampMs(), 'Applied for Web Designer at Cuervo')),
            'gmail.googleapis.com/gmail/v1/users/me/messages/m2*' => Http::response(self::message('m2', 't2', 'Interview invitation: Web Designer', now()->subDays(2)->getTimestampMs(), 'interview')),
            'gmail.googleapis.com/gmail/v1/users/me/messages/m3*' => Http::response(self::message('m3', 't3', 'Weekly tips', now()->subDay()->getTimestampMs(), 'newsletter')),
        ]);
        $ai = $this->mock(ApplicationAi::class);
        $base = ['company' => 'Cuervo Far East, Inc.', 'position' => 'Web Designer', 'location' => null, 'platform' => 'jobstreet', 'reference_number' => null, 'recruiter_name' => null, 'recruiter_email' => null, 'interview_at' => null, 'job_url' => 'https://ph.jobstreet.com/job/123'];
        $ai->shouldReceive('readEmail')->once()->ordered()->withArgs(fn ($e) => $e['body'] === 'Applied for Web Designer at Cuervo')->andReturn(['kind' => 'submitted', 'summary' => 'Submitted.'] + $base);
        $ai->shouldReceive('readEmail')->once()->ordered()->andReturn(['kind' => 'interview', 'summary' => 'Invited.', 'company' => 'cuervo far east, inc.'] + $base);
        $ai->shouldReceive('readEmail')->once()->ordered()->andReturn(['kind' => 'closed', 'summary' => 'Closed.'] + $base); // ignored

        $this->getJson('/api/applications/sync')->assertJsonPath('pending', 3);
        $this->postJson('/api/applications/sync')->assertJsonPath('read', 3)->assertJsonPath('created', 1)->assertJsonPath('updated', 1)->assertJsonPath('remaining', 0);

        $app = Application::sole();
        $this->assertSame('interview', $app->status); // the newer email wins
        $this->assertSame('gmail', $app->source);
        $this->assertSame('https://ph.jobstreet.com/job/123', $app->posting_url); // the job link found in the email
        $this->assertSame(['submitted', 'interview'], $app->events->pluck('type')->all());
        $this->assertSame('m1', $app->events[0]->gmail_message_id);
        $this->assertSame(3, GmailMessage::count());
        $this->assertNotNull(Integration::first()->last_synced_at);

        // Nothing new: no more AI calls.
        $this->getJson('/api/applications/sync')->assertJsonPath('pending', 0);
    }

    public function test_same_gmail_thread_different_jobs_stay_apart(): void
    {
        // Gmail threads every "successfully submitted" email together.
        Integration::create(['service' => 'gmail', 'access_token' => 't', 'expires_at' => now()->addHour()]);
        Http::fake([
            'gmail.googleapis.com/gmail/v1/users/me/messages?*' => Http::response(['messages' => [['id' => 'b'], ['id' => 'a']]]),
            'gmail.googleapis.com/gmail/v1/users/me/messages/a*' => Http::response(self::message('a', 'same', 'Your application was successfully submitted', now()->subDays(2)->getTimestampMs(), 'one')),
            'gmail.googleapis.com/gmail/v1/users/me/messages/b*' => Http::response(self::message('b', 'same', 'Your application was successfully submitted', now()->subDay()->getTimestampMs(), 'two')),
        ]);
        $base = ['kind' => 'submitted', 'location' => null, 'platform' => 'jobstreet', 'reference_number' => null, 'recruiter_name' => null, 'recruiter_email' => null, 'interview_at' => null, 'job_url' => null, 'summary' => 'Submitted.'];
        $ai = $this->mock(ApplicationAi::class);
        $ai->shouldReceive('readEmail')->once()->ordered()->andReturn(['company' => 'Webforest', 'position' => 'Front-End Developer'] + $base);
        $ai->shouldReceive('readEmail')->once()->ordered()->andReturn(['company' => 'Markem-Imaje', 'position' => 'Software Support Engineer'] + $base);

        $this->postJson('/api/applications/sync')->assertJsonPath('created', 2);
        $this->assertSame(['Webforest', 'Markem-Imaje'], Application::orderBy('id')->pluck('company')->all());
    }

    public function test_hourly_sync_only_for_users_who_synced_before(): void
    {
        $me = \Illuminate\Support\Facades\Auth::user();
        $other = User::factory()->create();
        Integration::create(['service' => 'gmail', 'access_token' => 't', 'expires_at' => now()->addHour(), 'last_synced_at' => now()->subHour()]);
        Integration::create(['user_id' => $other->id, 'service' => 'gmail', 'access_token' => 't', 'expires_at' => now()->addHour()]); // never synced
        Http::fake([
            'gmail.googleapis.com/gmail/v1/users/me/messages?*' => Http::response(['messages' => [['id' => 'n1']]]),
            'gmail.googleapis.com/gmail/v1/users/me/messages/n1*' => Http::response(self::message('n1', 't', 'Your application was successfully submitted', now()->getTimestampMs(), 'new')),
        ]);
        $this->mock(ApplicationAi::class)->shouldReceive('readEmail')->once()->andReturn(['kind' => 'submitted', 'company' => 'New Co', 'position' => 'Dev', 'location' => null, 'platform' => 'jobstreet', 'reference_number' => null, 'recruiter_name' => null, 'recruiter_email' => null, 'interview_at' => null, 'job_url' => null, 'summary' => 'Submitted.']);

        \Illuminate\Support\Facades\Auth::forgetUser();
        $this->artisan('app:sync-gmail')->assertSuccessful();

        $this->assertSame([$me->id], Application::withoutGlobalScopes()->pluck('user_id')->all()); // only the user who synced before
    }

    public function test_add_from_job_finder(): void
    {
        $job = \App\Models\JobPosting::create(['source' => 'remotive', 'external_id' => '1', 'title' => 'UI Developer', 'company' => 'Tech Inc.', 'description' => 'Build UIs', 'url' => 'https://x.test/1']);
        $job->remember(['cover_letter' => ['letter' => 'Dear team', 'add_if_true' => []]]);

        $this->postJson("/api/jobs/{$job->id}/application")->assertCreated()
            ->assertJsonPath('source', 'job_finder')->assertJsonPath('method', 'remotive')->assertJsonPath('cover_letter', 'Dear team');
        $this->postJson("/api/jobs/{$job->id}/application")->assertStatus(409); // only once
        $this->assertSame(['prepared', 'submitted'], Application::sole()->events->pluck('type')->all());
    }

    public function test_job_link_from_email_without_ai(): void
    {
        Http::fake(['url.jobstreet.com/*' => Http::response('', 307, ['Location' => 'https://ph.jobstreet.com/job/95884226?tracking=TMC-AppConfirmed'])]);
        $text = "Junior Full Stack Developer [https://url.jobstreet.com/ss/c/abc]\nMicrogenesis Business Systems\nMore jobs [https://url.jobstreet.com/ss/c/other]";
        $this->assertSame('https://ph.jobstreet.com/job/95884226', GmailSync::jobLink($text, 'Junior Full Stack Developer'));

        $indeed = 'Web Designer (https://apply.indeed.com/indeedapply/confirmemail/viewjob?iaUid=x&apiToken=secret&next=https%3A%2F%2Fjobs.example.com%2Fjob%2F7)';
        $this->assertSame('https://jobs.example.com/job/7', GmailSync::jobLink($indeed, 'Web Designer')); // no token kept
    }

    public function test_html_only_email_becomes_text(): void
    {
        $html = '<html><style>p{color:red}</style><p>Hi Juan,</p><p>Your application was <b>received</b>.</p></html>';
        $text = GmailSync::text(['mimeType' => 'text/html', 'body' => ['data' => strtr(base64_encode($html), '+/', '-_')]]);
        $this->assertStringContainsString('Your application was received.', $text);
        $this->assertStringNotContainsString('color', $text);
    }
}
