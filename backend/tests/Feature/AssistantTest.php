<?php

namespace Tests\Feature;

use App\Models\EmailThread;
use App\Models\Integration;
use App\Services\EmailAi;
use App\Services\EmailAssistant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AssistantTest extends TestCase
{
    use RefreshDatabase;

    private static function msg(string $id, string $from, string $body, int $minutesAgo, array $labels = []): array
    {
        return ['id' => $id, 'threadId' => 'th1', 'labelIds' => $labels, 'internalDate' => (string) now()->subMinutes($minutesAgo)->getTimestampMs(), 'payload' => [
            'mimeType' => 'text/plain',
            'headers' => [['name' => 'From', 'value' => $from], ['name' => 'Subject', 'value' => 'Interview for Web Developer'], ['name' => 'Message-ID', 'value' => "<{$id}@mail>"]],
            'body' => ['data' => rtrim(strtr(base64_encode($body), '+/', '-_'), '=')],
        ]];
    }

    private function connect(array $scopes): void
    {
        Integration::create(['service' => 'gmail', 'email' => 'me@gmail.com', 'scopes' => $scopes, 'access_token' => 't', 'expires_at' => now()->addHour()]);
    }

    private function analysis(array $over = []): array
    {
        return [...['relevant' => true, 'category' => 'interview', 'sender_name' => 'Ana HR', 'sender_email' => 'ana@acme.ph', 'company' => 'Acme', 'position' => 'Web Developer',
            'summary' => 'Invites you to an interview.', 'requested_action' => 'Confirm the schedule', 'interview_date' => 'Nov 20', 'interview_time' => '10:00 AM',
            'meeting_link' => 'https://meet.google.com/abc', 'deadline' => 'Nov 18', 'needs_reply' => true], ...$over];
    }

    public function test_sync_reads_conversation_once_and_drafts_a_reply(): void
    {
        $this->connect(['https://www.googleapis.com/auth/gmail.readonly']);
        Http::fake([
            'gmail.googleapis.com/gmail/v1/users/me/threads?*' => Http::response(['threads' => [['id' => 'th1', 'historyId' => '5']]]),
            'gmail.googleapis.com/gmail/v1/users/me/threads/th1*' => Http::response(['id' => 'th1', 'historyId' => '5', 'messages' => [
                self::msg('m1', 'Me <me@gmail.com>', 'Applying for Web Developer', 60, ['SENT']),
                self::msg('m2', 'Ana HR <ana@acme.ph>', "Can you come Nov 20, 10 AM?\n\nOn Mon, Ana wrote:\n> old", 10),
            ]]),
        ]);
        $ai = $this->mock(EmailAi::class);
        $ai->shouldReceive('analyze')->once()->andReturn($this->analysis());
        $ai->shouldReceive('interview')->once()->andReturn(['kind' => 'none']); // interview category: the scheduler reads it too
        $ai->shouldReceive('reply')->once()->andReturn(['reply' => 'Hi Ana, I confirm. Juan', 'to_fill' => []]);

        $this->getJson('/api/assistant/sync')->assertJsonPath('pending', 1);
        $this->postJson('/api/assistant/sync')->assertJsonPath('read', 1)->assertJsonPath('drafted', 1);
        $this->getJson('/api/assistant/summary')->assertJsonPath('needs_reply', 1);

        $thread = EmailThread::sole();
        $this->assertSame('Hi Ana, I confirm. Juan', $thread->draft);
        $this->assertTrue($thread->messages[0]->from_me);
        $this->assertSame('Can you come Nov 20, 10 AM?', $thread->messages[1]->body); // quoted part dropped

        $this->getJson('/api/assistant')->assertJsonPath('threads.0.company', 'Acme')->assertJsonPath('gmail.can_send', false);
        $this->getJson('/api/assistant/sync')->assertJsonPath('pending', 0); // same historyId: nothing new, no AI
    }

    public function test_archive_and_delete_stay_in_trabahanap(): void
    {
        $a = EmailThread::create(['thread_id' => 'a', 'relevant' => true, 'needs_reply' => true]);
        $b = EmailThread::create(['thread_id' => 'b', 'relevant' => true]);

        $this->patchJson("/api/assistant/threads/{$a->id}", ['archived' => true])->assertOk();
        $this->patchJson("/api/assistant/threads/{$b->id}", ['deleted' => true])->assertOk();
        $this->getJson('/api/assistant')->assertJsonCount(0, 'threads')->assertJsonPath('archived_count', 1)->assertJsonPath('needs_reply', 0);
        $this->getJson('/api/assistant?archived=1')->assertJsonCount(1, 'threads')->assertJsonPath('threads.0.thread_id', 'a');

        $this->patchJson("/api/assistant/threads/{$b->id}", ['deleted' => false]); // undo
        $this->getJson('/api/assistant')->assertJsonCount(1, 'threads');
    }

    public function test_notifications_until_opened(): void
    {
        $t = EmailThread::create(['thread_id' => 'r', 'relevant' => true, 'sender_name' => 'Ana', 'summary' => 'Invites you', 'last_message_at' => now()]);
        $a = \App\Models\Application::create(['company' => 'Acme', 'position' => 'Dev', 'status' => 'interview']);
        \App\Models\Application::create(['company' => 'Seen Co', 'position' => 'Dev', 'seen_at' => now()]);

        $this->getJson('/api/notifications')->assertJsonPath('unseen', 2)->assertJsonCount(2, 'items');
        $this->getJson("/api/assistant/threads/{$t->id}"); // opening marks it seen
        $this->getJson("/api/applications/{$a->id}");
        $this->getJson('/api/notifications')->assertJsonPath('unseen', 0);

        $t->update(['seen_at' => null]);
        $this->postJson('/api/notifications/seen')->assertNoContent();
        $this->getJson('/api/notifications')->assertJsonPath('unseen', 0);
    }

    public function test_drafts_queue(): void
    {
        $withDraft = EmailThread::create(['thread_id' => 'd', 'relevant' => true, 'needs_reply' => true, 'draft' => 'Hi, I confirm.']);
        $withDraft->messages()->create(['message_id' => 'x', 'from_email' => 'hr@acme.ph', 'sent_at' => now(), 'body' => 'Can you come Monday?']);
        $noDraft = EmailThread::create(['thread_id' => 'n', 'relevant' => true, 'needs_reply' => true]);

        $this->getJson('/api/assistant/drafts')
            ->assertJsonPath('drafts.0.draft', 'Hi, I confirm.')->assertJsonPath('drafts.0.their_message', 'Can you come Monday?')
            ->assertJsonPath('write', [$noDraft->id]);
        $this->getJson('/api/assistant')->assertJsonPath('drafts_count', 1);
    }

    public function test_apply_by_email_with_resume_attached(): void
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        \Illuminate\Support\Facades\Storage::disk('local')->put('resumes/cv.pdf', '%PDF-1.4 fake');
        $resume = \App\Models\Resume::create(['title' => 'CV', 'file_path' => 'resumes/cv.pdf', 'file_name' => 'Juan CV.pdf', 'mime_type' => 'application/pdf', 'file_size' => 13]);
        $this->connect(['https://www.googleapis.com/auth/gmail.readonly', EmailAssistant::COMPOSE]);

        $this->mock(EmailAi::class)->shouldReceive('application')->once()->andReturn(['subject' => 'Application for Web Developer – Juan', 'body' => 'Hello, I am applying.', 'to_fill' => []]);
        $this->postJson('/api/assistant/compose/generate', ['job_title' => 'Web Developer', 'company' => 'Acme', 'resume_id' => $resume->id])
            ->assertJsonPath('subject', 'Application for Web Developer – Juan');

        $email = ['to' => 'hr@acme.ph', 'company' => 'Acme', 'job_title' => 'Web Developer', 'job_description' => 'Build sites', 'subject' => 'Application', 'body' => 'Hello', 'resume_id' => $resume->id];
        $this->postJson('/api/assistant/compose/send', [...$email, 'body' => 'I have [years] years', 'send' => true])->assertStatus(422); // placeholder left

        Http::fake(['gmail.googleapis.com/gmail/v1/users/me/messages/send' => Http::response(['id' => 's1', 'threadId' => 'new1'])]);
        $this->postJson('/api/assistant/compose/send', [...$email, 'send' => true])->assertOk();

        Http::assertSent(function (Request $r) {
            $mime = base64_decode(strtr($r['raw'], '-_', '+/'));

            return str_contains($mime, 'To: hr@acme.ph') && str_contains($mime, 'multipart/mixed') && str_contains($mime, base64_encode('%PDF-1.4 fake'));
        });
        $this->assertSame('Acme', \App\Models\Application::sole()->company); // tracked in Applications
        $this->assertSame('new1', EmailThread::sole()->thread_id); // replies will show in the Assistant
    }

    public function test_compose_links_and_optional_company(): void
    {
        \App\Models\Profile::current()->update(['data' => ['personal' => ['full_name' => 'Juan', 'portfolio' => 'https://juan.dev', 'github' => 'https://github.com/juan', 'linkedin' => '']]]);
        $this->mock(EmailAi::class)->shouldReceive('application')->once()
            ->withArgs(fn ($job, $me) => $me['portfolio'] === 'https://juan.dev' && ! isset($me['github']) && $job['attachment'] === null) // only the links picked; no resume
            ->andReturn(['subject' => 'S', 'body' => 'B', 'to_fill' => []]);
        $this->postJson('/api/assistant/compose/generate', ['job_title' => 'Designer', 'links' => ['portfolio']])->assertOk();

        $this->assertSame('Acme Corp', EmailAssistant::companyFromEmail('hr@acme-corp.com.ph'));
        $this->assertSame('Company not stated', EmailAssistant::companyFromEmail('boss@gmail.com'));
    }

    public function test_employer_emails_update_their_application(): void
    {
        $this->connect(['https://www.googleapis.com/auth/gmail.readonly']);
        $app = \App\Models\Application::create(['company' => 'ACME', 'position' => 'web developer', 'status' => 'submitted', 'method' => 'jobstreet', 'source' => 'gmail']);
        Http::fake([
            'gmail.googleapis.com/gmail/v1/users/me/threads?*' => Http::response(['threads' => [['id' => 'th1', 'historyId' => '5'], ['id' => 'th2', 'historyId' => '6']]]),
            'gmail.googleapis.com/gmail/v1/users/me/threads/th1*' => Http::response(['id' => 'th1', 'historyId' => '5', 'messages' => [self::msg('m1', 'Ana HR <ana@acme.ph>', 'Interview?', 10)]]),
            'gmail.googleapis.com/gmail/v1/users/me/threads/th2*' => Http::response(['id' => 'th2', 'historyId' => '6', 'messages' => [self::msg('m2', 'Beta HR <hr@beta.ph>', 'Sorry', 5)]]),
        ]);
        $ai = $this->mock(EmailAi::class);
        $ai->shouldReceive('analyze')->andReturn(
            $this->analysis(['needs_reply' => false]), // Acme: interview
            $this->analysis(['category' => 'rejection', 'company' => 'Beta', 'position' => 'Designer', 'needs_reply' => false]),
        );
        $ai->shouldReceive('interview')->andReturn(['kind' => 'none']);

        $this->postJson('/api/assistant/sync')->assertOk();

        $this->assertSame('interview', $app->fresh()->status); // matched by company and position, any letter case
        $this->assertSame('Interview invitation', $app->events()->sole()->title);
        $beta = \App\Models\Application::where('company', 'Beta')->sole(); // no application yet: made from the email
        $this->assertSame(['rejected', 'email', 'gmail'], [$beta->status, $beta->method, $beta->source]);
        $this->assertSame($app->id, EmailThread::where('thread_id', 'th1')->value('application_id'));
    }

    public function test_sending_needs_permission_filled_placeholders_and_threads_the_reply(): void
    {
        $this->connect(['https://www.googleapis.com/auth/gmail.readonly']);
        $thread = EmailThread::create(['thread_id' => 'th1', 'relevant' => true, 'subject' => 'Interview', 'sender_email' => 'ana@acme.ph', 'needs_reply' => true]);
        $thread->messages()->create(['message_id' => 'm2', 'rfc_message_id' => '<m2@mail>', 'from_email' => 'ana@acme.ph', 'sent_at' => now(), 'body' => 'Hi']);

        $this->postJson("/api/assistant/threads/{$thread->id}/send", ['draft' => 'Yes'])->assertStatus(409); // no send permission

        Integration::first()->update(['scopes' => ['https://www.googleapis.com/auth/gmail.readonly', EmailAssistant::COMPOSE]]);
        $this->postJson("/api/assistant/threads/{$thread->id}/send", ['draft' => 'I am free at [your time]'])->assertStatus(422);

        Http::fake(['gmail.googleapis.com/gmail/v1/users/me/messages/send' => Http::response(['id' => 'sent1'])]);
        $this->postJson("/api/assistant/threads/{$thread->id}/send", ['draft' => 'See you then.'])
            ->assertJsonPath('needs_reply', false)->assertJsonPath('messages.1.from_me', true);

        Http::assertSent(function (Request $r) {
            $mime = base64_decode(strtr($r['raw'], '-_', '+/'));

            return $r['threadId'] === 'th1' && str_contains($mime, 'To: ana@acme.ph') && str_contains($mime, 'In-Reply-To: <m2@mail>');
        });
    }

    public function test_my_reply_accepting_a_time_confirms_the_interview(): void
    {
        $this->connect(['https://www.googleapis.com/auth/gmail.readonly', EmailAssistant::COMPOSE]);
        $thread = EmailThread::create(['thread_id' => 'th1', 'relevant' => true, 'category' => 'interview', 'subject' => 'Interview', 'sender_email' => 'ana@acme.ph', 'needs_reply' => true]);
        $thread->messages()->create(['message_id' => 'm1', 'from_email' => 'ana@acme.ph', 'sent_at' => now(), 'body' => 'Tuesday 10 AM or 2 PM?']);
        $i = \App\Models\Interview::create(['email_thread_id' => $thread->id, 'company' => 'Acme', 'status' => 'invited']);
        Http::fake(['gmail.googleapis.com/*' => Http::response(['id' => 'sent1'])]);
        $this->mock(EmailAi::class)->shouldReceive('interview')->once()->andReturn([
            'kind' => 'scheduled', 'company' => 'Acme', 'position' => null, 'interviewer' => null, 'recruiter_email' => null, 'type' => 'video',
            'meeting_link' => null, 'location' => null, 'timezone' => 'Asia/Manila', 'duration_minutes' => 60, 'slots' => [['date' => '2030-01-08', 'time' => '10:00']],
        ]);

        $this->postJson("/api/assistant/threads/{$thread->id}/send", ['draft' => 'Tuesday 10 AM works for me.'])->assertOk();

        $this->assertSame('confirmed', $i->fresh()->status);
        $this->assertSame('2030-01-08 02:00:00', $i->fresh()->starts_at->format('Y-m-d H:i:s'));
    }
}
