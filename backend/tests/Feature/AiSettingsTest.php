<?php

namespace Tests\Feature;

use App\Models\EmailThread;
use App\Models\IntegrationLog;
use App\Models\Resume;
use App\Models\User;
use App\Services\AiSettings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AiSettingsTest extends TestCase
{
    use RefreshDatabase;

    public function test_defaults_save_and_validation(): void
    {
        $this->getJson('/api/ai-settings')->assertOk()
            ->assertJsonPath('settings.automations.auto_drafts', true)
            ->assertJsonPath('settings.writing.letter_tone', 'warm')
            ->assertJsonPath('calendar', null);

        $this->putJson('/api/ai-settings', ['automations' => ['auto_drafts' => false], 'writing' => ['letter_tone' => 'formal', 'bogus' => 1]])
            ->assertOk()->assertJsonPath('settings.automations.auto_drafts', false)
            ->assertJsonPath('settings.automations.gmail_sync', true) // untouched ones keep their value
            ->assertJsonPath('settings.writing.letter_tone', 'formal');
        $this->assertArrayNotHasKey('bogus', auth()->user()->fresh()->ai_settings['writing']);

        $theirs = Resume::withoutGlobalScopes()->create(['user_id' => User::factory()->create()->id, 'title' => 'Not mine']);
        $this->putJson('/api/ai-settings', ['writing' => ['default_resume_id' => $theirs->id, 'summary_style' => 'poetic'], 'email' => ['excluded_categories' => ['spam']]])
            ->assertJsonValidationErrors(['writing.default_resume_id', 'writing.summary_style', 'email.excluded_categories.0']);
    }

    public function test_settings_change_what_the_app_does(): void
    {
        EmailThread::create(['thread_id' => 'a', 'relevant' => true, 'category' => 'confirmation']);
        EmailThread::create(['thread_id' => 'b', 'relevant' => true, 'category' => 'interview']);
        $this->putJson('/api/ai-settings', ['email' => ['excluded_categories' => ['confirmation']], 'automations' => ['notifications' => false]]);

        $this->getJson('/api/assistant')->assertJsonCount(1, 'threads')->assertJsonPath('threads.0.thread_id', 'b');
        $this->getJson('/api/notifications')->assertJsonPath('unseen', 0)->assertJsonPath('off', true);

        $this->putJson('/api/ai-settings', ['writing' => ['letter_tone' => 'direct', 'letter_length' => 'short']]);
        $this->assertStringContainsString('direct, confident', AiSettings::prompt('application'));
        $this->assertSame('', AiSettings::prompt('letter')); // cover letters get tone and length directly (JobAi::letter)
        $this->assertStringNotContainsString('words', AiSettings::prompt('reply')); // replies get the tone only
        $this->assertSame('', AiSettings::prompt('analyze'));

        $this->assertStringContainsString('exactly 1 page of short bond', AiSettings::prompt('writeResume')); // default: one page
        $this->putJson('/api/ai-settings', ['writing' => ['resume_pages' => 2]])->assertJsonPath('settings.writing.resume_pages', 2);
        $this->assertStringContainsString('exactly 2 pages', AiSettings::prompt('tailor'));
        $this->assertStringNotContainsString('pages', AiSettings::prompt('writeSummary'));
        $this->putJson('/api/ai-settings', ['writing' => ['resume_pages' => 9]])->assertJsonValidationErrors('writing.resume_pages');
    }

    public function test_usage_and_activity_costs(): void
    {
        IntegrationLog::record('claude', 'reply', true, null, [1_000_000, 100_000], 'claude-opus-5-5'); // $4 + $2
        IntegrationLog::record('claude', 'analyze', true, null, [1_000_000, 0], 'claude-haiku-5-5'); // $0.10

        $this->getJson('/api/ai-settings')->assertJsonPath('usage.month.calls', 2)->assertJsonPath('usage.month.cost', 6.1)
            ->assertJsonPath('usage.month.models.0.model', 'claude-opus-5-5');
        $this->getJson('/api/ai-settings/activity')->assertJsonPath('data.0.action', 'analyze')->assertJsonPath('data.0.cost', 0.1);
    }
}
