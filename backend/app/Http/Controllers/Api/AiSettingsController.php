<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\EmailThread;
use App\Models\Integration;
use App\Models\IntegrationLog;
use App\Services\AiSettings;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/** AI Settings (frontend: src/pages/settings): usage and costs, automations, writing, email, activity. */
class AiSettingsController extends Controller
{
    public function show()
    {
        $calendar = Integration::where('service', 'calendar')->where('status', 'connected')->first();

        return [
            'settings' => AiSettings::for(),
            // "Add confirmed interviews to Calendar" lives on the Calendar connection (also on Integrations).
            'calendar' => $calendar ? ['add_events' => (bool) ($calendar->settings['sync_events'] ?? true), 'name' => $calendar->settings['calendar_name'] ?? $calendar->email] : null,
            'usage' => [
                'month' => $this->usage(now()->startOfMonth()),
                'last_month' => $this->usage(now()->subMonthNoOverflow()->startOfMonth(), now()->startOfMonth()),
            ],
            'models' => ['main' => config('services.anthropic.model'), 'email' => config('services.anthropic.email_model')],
            'usd_to_php' => config('services.anthropic.usd_to_php'), // costs below are US$; the page shows pesos
        ];
    }

    public function update(Request $request)
    {
        $data = $request->validate([
            'automations' => ['sometimes', 'array'],
            'automations.*' => ['boolean'],
            'writing' => ['sometimes', 'array'],
            'writing.default_resume_id' => ['nullable', 'integer', Rule::exists('resumes', 'id')->where('user_id', Auth::id())],
            'writing.summary_style' => ['sometimes', Rule::in(AiSettings::SUMMARY_STYLES)],
            'writing.letter_tone' => ['sometimes', Rule::in(AiSettings::LETTER_TONES)],
            'writing.letter_length' => ['sometimes', Rule::in(AiSettings::LETTER_LENGTHS)],
            'writing.resume_pages' => ['sometimes', 'integer', 'between:1,3'],
            'email' => ['sometimes', 'array'],
            'email.excluded_categories' => ['array'],
            'email.excluded_categories.*' => [Rule::in(EmailThread::CATEGORIES)],
            'calendar_add_events' => ['sometimes', 'boolean'],
        ], ['writing.default_resume_id.exists' => 'That resume no longer exists.']);

        if (array_key_exists('calendar_add_events', $data)) {
            $calendar = Integration::where('service', 'calendar')->firstOrFail();
            $calendar->update(['settings' => [...($calendar->settings ?? []), 'sync_events' => $data['calendar_add_events']]]);
        }
        $current = AiSettings::for();
        foreach (['automations', 'writing', 'email'] as $group) {
            $current[$group] = array_replace($current[$group], array_intersect_key($data[$group] ?? [], AiSettings::DEFAULTS[$group]));
        }
        Auth::user()->forceFill(['ai_settings' => $current])->save();

        return $this->show();
    }

    // Every Claude call: what, when, which model, tokens and estimated cost. Newest first, 25 a page.
    public function activity()
    {
        $page = IntegrationLog::where('service', 'claude')->where('action', '!=', 'test')->latest('id')->paginate(25);
        $page->getCollection()->transform(fn ($l) => [
            ...$l->only(['id', 'action', 'ok', 'message', 'model', 'input_tokens', 'output_tokens', 'created_at']),
            'cost' => $l->ok || $l->input_tokens ? round(AiSettings::cost($l->model, (int) $l->input_tokens, (int) $l->output_tokens), 4) : 0,
        ]);

        return $page;
    }

    // Calls, tokens and estimated US$ between two times, in total and per model.
    private function usage($from, $to = null): array
    {
        $rows = IntegrationLog::where('service', 'claude')->where('action', '!=', 'test')->where('created_at', '>=', $from)
            ->when($to, fn ($q) => $q->where('created_at', '<', $to))
            ->selectRaw('model, count(*) as calls, coalesce(sum(input_tokens), 0) as input_tokens, coalesce(sum(output_tokens), 0) as output_tokens')
            ->groupBy('model')->get();
        $models = $rows->map(fn ($r) => [
            'model' => $r->model, 'calls' => (int) $r->calls, 'input_tokens' => (int) $r->input_tokens, 'output_tokens' => (int) $r->output_tokens,
            'cost' => round(AiSettings::cost($r->model, (int) $r->input_tokens, (int) $r->output_tokens), 4),
        ])->sortByDesc('cost')->values();

        return [
            'calls' => $models->sum('calls'), 'input_tokens' => $models->sum('input_tokens'), 'output_tokens' => $models->sum('output_tokens'),
            'cost' => round($models->sum('cost'), 4), 'models' => $models,
        ];
    }
}
