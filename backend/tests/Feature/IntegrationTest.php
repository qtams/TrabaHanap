<?php

namespace Tests\Feature;

use App\Models\Integration;
use App\Models\IntegrationLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class IntegrationTest extends TestCase
{
    use RefreshDatabase;

    private function googleConfigured(): void
    {
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => 'secret', 'services.frontend_url' => 'http://app.test']);
    }

    public function test_overview_and_claude_usage_per_user(): void
    {
        IntegrationLog::record('claude', 'analyze', true, null, [100, 20]);
        IntegrationLog::record('claude', 'tailor', false, 'Overloaded');
        IntegrationLog::create(['user_id' => User::factory()->create()->id, 'service' => 'claude', 'action' => 'analyze', 'ok' => true, 'input_tokens' => 999]);

        $this->getJson('/api/integrations')
            ->assertJsonPath('claude.usage', ['calls' => 2, 'failed' => 1, 'input_tokens' => 100, 'output_tokens' => 20])
            ->assertJsonPath('claude.usage_all', null) // not an admin
            ->assertJsonPath('claude.failed_7_days', 1)
            ->assertJsonPath('claude.last_error.message', 'Overloaded')
            ->assertJsonPath('gmail', null)
            ->assertJsonMissingPath('claude.key');
        $this->getJson('/api/integrations/logs')->assertJsonCount(2); // only their own
    }

    public function test_connect_needs_google_setup(): void
    {
        config(['services.google.client_id' => null]);
        $this->postJson('/api/integrations/gmail/connect')->assertStatus(503);
        $this->postJson('/api/integrations/zoom/connect')->assertNotFound();
    }

    public function test_connect_gmail_check_and_disconnect(): void
    {
        $this->googleConfigured();
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'at', 'refresh_token' => 'rt', 'expires_in' => 3600, 'scope' => 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose']),
            'openidconnect.googleapis.com/*' => Http::response(['email' => 'juan@gmail.com']),
            'gmail.googleapis.com/*' => Http::response(['emailAddress' => 'juan@gmail.com', 'messagesTotal' => 42]),
            'oauth2.googleapis.com/revoke' => Http::response(),
        ]);

        $url = $this->postJson('/api/integrations/gmail/connect')->json('url');
        $this->assertStringContainsString('gmail.readonly', urldecode($url));
        parse_str(parse_url($url, PHP_URL_QUERY), $query);

        // Wrong state: refused.
        $this->actingAs(Auth::user(), 'web')->get('/api/oauth/google/callback?state=nope&code=c')
            ->assertRedirectContains('error=');

        $this->postJson('/api/integrations/gmail/connect');
        $state = session('google_oauth.state');
        $this->actingAs(Auth::user(), 'web')->get("/api/oauth/google/callback?state={$state}&code=c")
            ->assertRedirect('http://app.test/integrations?connected=gmail');

        $gmail = Integration::firstWhere('service', 'gmail');
        $this->assertSame('juan@gmail.com', $gmail->email);
        $this->assertNotSame('at', $gmail->getRawOriginal('access_token')); // stored encrypted
        $this->getJson('/api/integrations')->assertJsonPath('gmail.email', 'juan@gmail.com')->assertJsonMissingPath('gmail.access_token');

        $this->postJson('/api/integrations/gmail/check')->assertJsonPath('messages_total', 42);
        $this->deleteJson('/api/integrations/gmail')->assertNoContent();
        $this->assertSame(0, Integration::count());
    }

    public function test_expired_token_is_refreshed_and_calendar_settings_saved(): void
    {
        $this->googleConfigured();
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'new', 'expires_in' => 3600]),
            'www.googleapis.com/calendar/*' => Http::response(['items' => [['id' => 'primary@x', 'summary' => 'Juan', 'primary' => true]]]),
        ]);
        Integration::create(['service' => 'calendar', 'access_token' => 'old', 'refresh_token' => 'rt', 'expires_at' => now()->subMinute()]);

        $this->postJson('/api/integrations/calendar/check')->assertJsonPath('calendars.0.name', 'Juan');
        $this->assertSame('new', Integration::first()->access_token);

        $this->putJson('/api/integrations/calendar', ['calendar_id' => 'primary@x', 'calendar_name' => 'Juan', 'sync_events' => true])
            ->assertJsonPath('settings.sync_events', true);
    }

    public function test_own_google_app(): void
    {
        config(['services.google.client_id' => null]);
        Http::fake(['oauth2.googleapis.com/revoke' => Http::response()]);
        Integration::create(['service' => 'gmail', 'access_token' => 'old']);

        $this->putJson('/api/integrations/google-app', ['client_id' => 'nope', 'client_secret' => 'GOCSPX-1234567890'])
            ->assertJsonValidationErrors('client_id');
        $this->putJson('/api/integrations/google-app', ['client_id' => '123-abc.apps.googleusercontent.com', 'client_secret' => 'GOCSPX-1234567890'])->assertOk();

        $this->assertSame(0, Integration::count()); // old connection dropped: its token belongs to the old app
        $this->assertNotSame('GOCSPX-1234567890', Auth::user()->fresh()->getRawOriginal('google_client_secret'));
        $this->getJson('/api/integrations')->assertJsonPath('google_configured', true)
            ->assertJsonPath('google_app.client_id', '123-abc.apps.googleusercontent.com')->assertDontSee('GOCSPX');
        $this->assertStringContainsString('client_id=123-abc', $this->postJson('/api/integrations/gmail/connect')->json('url'));
        $this->getJson('/api/me')->assertDontSee('GOCSPX')->assertDontSee('123-abc');

        $this->deleteJson('/api/integrations/google-app')->assertNoContent();
        $this->getJson('/api/integrations')->assertJsonPath('google_configured', false);
    }

    public function test_revoked_access_marks_connection_expired(): void
    {
        $this->googleConfigured();
        Http::fake(['oauth2.googleapis.com/token' => Http::response(['error' => 'invalid_grant'], 400)]);
        Integration::create(['service' => 'gmail', 'access_token' => 'old', 'refresh_token' => 'rt', 'expires_at' => now()->subMinute()]);

        $this->postJson('/api/integrations/gmail/check')->assertStatus(409);
        $this->assertSame('expired', Integration::first()->status);
        $this->assertFalse(IntegrationLog::first()->ok);
    }
}
