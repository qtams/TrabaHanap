<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Integration;
use App\Models\IntegrationLog;
use App\Services\Google;
use Anthropic\Client;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Throwable;

/** Integrations page (frontend: src/pages/integrations): Claude status and usage, Gmail, Calendar, logs. */
class IntegrationController extends Controller
{
    public function index()
    {
        $connections = Integration::all()->keyBy('service');

        return [
            'claude' => [
                'configured' => (bool) config('services.anthropic.key'), // the key itself never leaves .env
                'model' => config('services.anthropic.model'),
                'usage' => $this->usage(IntegrationLog::query()),
                // Admins also see the whole app's use (logs of every user).
                'usage_all' => Auth::user()->role === 'admin' ? $this->usage(IntegrationLog::withoutGlobalScope('owner')) : null,
                ...$this->lastTimes('claude'),
            ],
            'google_configured' => Google::configured(),
            // Their own Google app (the secret never leaves the server), or the server's.
            'google_app' => [
                'own' => (bool) Auth::user()->google_client_id,
                'client_id' => Auth::user()->google_client_id,
                'server' => (bool) (config('services.google.client_id') && config('services.google.client_secret')),
                'redirect_uri' => config('services.google.redirect'),
            ],
            'gmail' => $connections->get('gmail'),
            'calendar' => $connections->get('calendar'),
            'summary' => collect(['claude', 'gmail', 'calendar'])->mapWithKeys(fn ($s) => [$s => $this->lastTimes($s)]),
        ];
    }

    // Recent calls to outside services, newest first.
    public function logs(Request $request)
    {
        $service = $request->validate(['service' => ['nullable', Rule::in(['claude', 'gmail', 'calendar'])]])['service'] ?? null;

        return IntegrationLog::when($service, fn ($q) => $q->where('service', $service))->latest('id')->limit(100)->get();
    }

    // Checks the API key and model with a free call (model info, no tokens used).
    public function testClaude()
    {
        $key = config('services.anthropic.key');
        abort_unless($key, 503, 'ANTHROPIC_API_KEY is not set in backend/.env.');
        try {
            (new Client(apiKey: $key))->models->retrieve(config('services.anthropic.model'));
        } catch (Throwable $e) {
            IntegrationLog::record('claude', 'test', false, $e->getMessage());
            abort(502, 'Claude didn\'t accept the connection: '.Str::limit($e->getMessage(), 200));
        }
        IntegrationLog::record('claude', 'test', true);

        return ['ok' => true];
    }

    // Step 1 of connecting: the Google sign-in page to send the browser to.
    public function connect(string $service, Google $google)
    {
        $state = Str::random(40);
        session()->put('google_oauth', ['state' => $state, 'service' => $service, 'user_id' => Auth::id()]);

        return ['url' => $google->authUrl($service, $state)];
    }

    // Step 2: Google sends the browser back here (a web route, see routes/web.php); then back to the page.
    public function callback(Request $request, Google $google)
    {
        if (! Auth::check()) {
            return redirect(config('services.frontend_url').'/login');
        }
        $pending = session()->pull('google_oauth');
        $back = fn (array $query) => redirect(config('services.frontend_url').'/integrations?'.http_build_query($query));

        if (! $pending || ! hash_equals($pending['state'], (string) $request->query('state')) || $pending['user_id'] !== Auth::id()) {
            return $back(['error' => 'The sign-in didn\'t match this session. Try connecting again.']);
        }
        if ($request->query('error')) { // e.g. access_denied: they pressed Cancel
            IntegrationLog::record($pending['service'], 'connect', false, 'Google sign-in was cancelled.');

            return $back(['error' => 'Google sign-in was cancelled.']);
        }
        try {
            $google->connect($pending['service'], (string) $request->query('code'));
        } catch (Throwable $e) {
            IntegrationLog::record($pending['service'], 'connect', false, $e->getMessage());

            return $back(['error' => $e->getMessage()]);
        }
        IntegrationLog::record($pending['service'], 'connect', true);

        return $back(['connected' => $pending['service']]);
    }

    // Test the connection with a real read: Gmail profile, or the list of calendars.
    public function check(string $service, Google $google)
    {
        $integration = Integration::where('service', $service)->firstOrFail();

        if ($service === 'gmail') {
            $profile = $google->get($integration, 'https://gmail.googleapis.com/gmail/v1/users/me/profile');

            return ['integration' => $integration->fresh(), 'messages_total' => $profile['messagesTotal'] ?? null];
        }

        $list = $google->get($integration, 'https://www.googleapis.com/calendar/v3/users/me/calendarList', ['minAccessRole' => 'writer']);

        return [
            'integration' => $integration->fresh(),
            'calendars' => collect($list['items'] ?? [])->map(fn ($c) => ['id' => $c['id'], 'name' => $c['summaryOverride'] ?? $c['summary'], 'primary' => $c['primary'] ?? false])->values(),
        ];
    }

    // Calendar: which calendar interview events go to, and whether to add them automatically.
    public function updateCalendar(Request $request)
    {
        $integration = Integration::where('service', 'calendar')->firstOrFail();
        $settings = $request->validate([
            'calendar_id' => ['required', 'string', 'max:255'],
            'calendar_name' => ['required', 'string', 'max:255'],
            'sync_events' => ['required', 'boolean'],
        ]);
        $integration->update(['settings' => $settings]);

        return $integration;
    }

    // Use my own Google app: their OAuth client from Google Cloud Console.
    public function saveGoogleApp(Request $request, Google $google)
    {
        $app = $request->validate([
            'client_id' => ['required', 'string', 'max:255', 'regex:/^[\w-]+\.apps\.googleusercontent\.com$/'],
            'client_secret' => ['required', 'string', 'min:10', 'max:255'],
        ], ['client_id.regex' => 'A client ID ends with .apps.googleusercontent.com.']);

        $this->switchGoogleApp($google, $app['client_id'], $app['client_secret']);

        return ['ok' => true];
    }

    // Back to the server's Google app.
    public function removeGoogleApp(Google $google)
    {
        $this->switchGoogleApp($google, null, null);

        return response()->noContent();
    }

    // Tokens only work with the app that issued them, so existing connections are dropped (and revoked).
    private function switchGoogleApp(Google $google, ?string $id, ?string $secret): void
    {
        Integration::all()->each(fn ($i) => $google->disconnect($i));
        Auth::user()->forceFill(['google_client_id' => $id, 'google_client_secret' => $secret])->save();
    }

    public function disconnect(string $service, Google $google)
    {
        $google->disconnect(Integration::where('service', $service)->firstOrFail());

        return response()->noContent();
    }

    // This month's Claude calls and tokens.
    private function usage($query): array
    {
        $row = $query->where('service', 'claude')->where('action', '!=', 'test')->where('created_at', '>=', now()->startOfMonth())
            ->selectRaw('count(*) as calls, sum(case when ok then 0 else 1 end) as failed, coalesce(sum(input_tokens), 0) as input_tokens, coalesce(sum(output_tokens), 0) as output_tokens')
            ->first();

        return array_map('intval', $row->only(['calls', 'failed', 'input_tokens', 'output_tokens']));
    }

    private function lastTimes(string $service): array
    {
        $logs = IntegrationLog::where('service', $service);

        return [
            'last_success_at' => (clone $logs)->where('ok', true)->max('created_at'),
            'last_error' => (clone $logs)->where('ok', false)->latest('id')->first(['message', 'created_at']),
            'failed_7_days' => (clone $logs)->where('ok', false)->where('created_at', '>=', now()->subDays(7))->count(),
        ];
    }
}
