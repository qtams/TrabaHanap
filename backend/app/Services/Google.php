<?php

namespace App\Services;

use App\Models\Integration;
use App\Models\IntegrationLog;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Google OAuth and API calls for Gmail and Google Calendar (plain HTTP, no SDK).
 * Each service is its own connection with its own token, so one can be disconnected alone.
 */
class Google
{
    // Read-only Gmail (for application emails); Calendar: pick a calendar and add interview events.
    public const SCOPES = [
        // compose: Gmail Assistant saves drafts and sends the replies the user approves.
        'gmail' => ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose'],
        'calendar' => ['openid', 'email', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events'],
    ];

    /** [client id, secret]: the signed-in user's own Google app when they added one, else the server's. */
    // How Google's consent screen words each permission (so the error matches what they saw).
    private const SCOPE_NAMES = [
        'https://www.googleapis.com/auth/gmail.readonly' => 'View your email messages and settings',
        'https://www.googleapis.com/auth/gmail.compose' => 'Manage drafts and send emails',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly' => 'See the list of Google calendars you’re subscribed to',
        'https://www.googleapis.com/auth/calendar.events' => 'View and edit events on all your calendars',
    ];

    public static function client(): array
    {
        $user = Auth::user();

        return $user?->google_client_id
            ? [$user->google_client_id, $user->google_client_secret]
            : [config('services.google.client_id'), config('services.google.client_secret')];
    }

    public static function configured(): bool
    {
        [$id, $secret] = self::client();

        return (bool) ($id && $secret);
    }

    public function authUrl(string $service, string $state): string
    {
        abort_unless(self::configured(), 503, 'Google sign-in isn\'t set up yet: add your own Google app on this page, or ask an admin to add one to the server.');

        return 'https://accounts.google.com/o/oauth2/v2/auth?'.http_build_query([
            'client_id' => self::client()[0],
            'redirect_uri' => config('services.google.redirect'),
            'response_type' => 'code',
            'scope' => implode(' ', self::SCOPES[$service]),
            'access_type' => 'offline', // a refresh token, so it keeps working
            'prompt' => 'consent',
            'state' => $state,
        ]);
    }

    /** Trade the callback code for tokens, and save the connection for the signed-in user. */
    public function connect(string $service, string $code): Integration
    {
        $tokens = $this->token(['grant_type' => 'authorization_code', 'code' => $code, 'redirect_uri' => config('services.google.redirect')]);
        $granted = explode(' ', $tokens['scope'] ?? '');
        // Google's consent screen has a checkbox per permission (they can start unticked); without them the service can't work.
        $missing = array_diff(array_slice(self::SCOPES[$service], 2), $granted); // skip openid, email
        if ($missing) {
            $names = implode(' and ', array_map(fn ($s) => '"'.self::SCOPE_NAMES[$s].'"', $missing));
            throw new HttpException(422, "Google didn't allow {$names}. Connect again and tick that box on Google's screen.");
        }
        $email = Http::withToken($tokens['access_token'])->get('https://openidconnect.googleapis.com/v1/userinfo')->json('email');

        return Integration::updateOrCreate(['service' => $service], [
            'email' => $email,
            'scopes' => $granted,
            'access_token' => $tokens['access_token'],
            'refresh_token' => $tokens['refresh_token'] ?? Integration::where('service', $service)->first()?->refresh_token,
            'expires_at' => now()->addSeconds(($tokens['expires_in'] ?? 3600) - 60),
            'status' => 'connected',
            'connected_at' => now(),
            'last_checked_at' => now(),
        ]);
    }

    /**
     * GET a Google API as this connection, refreshing the token first when it has expired. Failures are
     * always logged; successes only when $log (a sync reading many emails logs once itself).
     */
    public function get(Integration $integration, string $url, array $query = [], string $action = 'check', bool $log = true): array
    {
        $response = Http::withToken($this->accessToken($integration))->timeout(20)->get($url, $query);
        if ($response->failed()) {
            $message = $response->json('error.message') ?? "Google answered {$response->status()}.";
            IntegrationLog::record($integration->service, $action, false, $message);
            if ($response->status() === 401) {
                $integration->update(['status' => 'expired']);
            }
            throw new HttpException(502, "Google: {$message}");
        }
        if ($log) {
            IntegrationLog::record($integration->service, $action, true);
        }
        $integration->update(['last_checked_at' => now()]);

        return $response->json();
    }

    /** POST / PUT / DELETE a Google API as this connection (drafts, sending). Logged. */
    public function send(Integration $integration, string $method, string $url, array $body, string $action): array
    {
        $response = Http::withToken($this->accessToken($integration))->timeout(20)->{$method}($url, $body);
        if ($response->failed()) {
            $message = $response->json('error.message') ?? "Google answered {$response->status()}.";
            IntegrationLog::record($integration->service, $action, false, $message);
            throw new HttpException(502, "Google: {$message}");
        }
        IntegrationLog::record($integration->service, $action, true);

        return $response->json() ?? []; // DELETE answers with no body
    }

    /** Revoke the token at Google (best effort) and forget the connection. */
    public function disconnect(Integration $integration): void
    {
        Http::asForm()->post('https://oauth2.googleapis.com/revoke', ['token' => $integration->refresh_token ?? $integration->access_token]);
        IntegrationLog::record($integration->service, 'disconnect', true);
        $integration->delete();
    }

    private function accessToken(Integration $integration): string
    {
        if ($integration->expires_at?->isFuture()) {
            return $integration->access_token;
        }
        if (! $integration->refresh_token) {
            $integration->update(['status' => 'expired']);
            throw new HttpException(409, 'The Google connection expired. Connect it again.');
        }
        try {
            $tokens = $this->token(['grant_type' => 'refresh_token', 'refresh_token' => $integration->refresh_token]);
        } catch (HttpException $e) {
            IntegrationLog::record($integration->service, 'refresh', false, $e->getMessage());
            $integration->update(['status' => 'expired']);
            throw new HttpException(409, 'Google no longer accepts this connection (access removed or expired). Connect it again.');
        }
        $integration->update([
            'access_token' => $tokens['access_token'],
            'expires_at' => now()->addSeconds(($tokens['expires_in'] ?? 3600) - 60),
            'status' => 'connected',
        ]);

        return $tokens['access_token'];
    }

    private function token(array $params): array
    {
        [$id, $secret] = self::client();
        $response = Http::asForm()->timeout(20)->post('https://oauth2.googleapis.com/token', $params + ['client_id' => $id, 'client_secret' => $secret]);
        if ($response->failed() || ! $response->json('access_token')) {
            throw new HttpException(502, 'Google: '.($response->json('error_description') ?? $response->json('error') ?? 'sign-in failed.'));
        }

        return $response->json();
    }
}
