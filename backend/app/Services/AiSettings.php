<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\Auth;

/**
 * The signed-in user's AI Settings (users.ai_settings, merged over the defaults): which automations run,
 * how the AI writes, and which email categories Gmail Assistant leaves out. The safety rules are not
 * settings: they are in every prompt and the code, and can't be turned off.
 */
class AiSettings
{
    public const DEFAULTS = [
        'automations' => ['gmail_sync' => true, 'auto_drafts' => true, 'interview_detection' => true, 'notifications' => true],
        // resume_pages: how many pages a resume the AI writes should fill (1 = one short bond page).
        'writing' => ['default_resume_id' => null, 'summary_style' => 'balanced', 'letter_tone' => 'warm', 'letter_length' => 'standard', 'resume_pages' => 1],
        'email' => ['excluded_categories' => []],
    ];

    public const SUMMARY_STYLES = ['short', 'balanced', 'achievements'];

    public const LETTER_TONES = ['formal', 'warm', 'direct'];

    public const LETTER_LENGTHS = ['short', 'standard', 'long'];

    // Prices in US$ per million tokens [input, output] (Claude API list prices, prompts up to 100K tokens).
    public const PRICES = [
        'claude-opus-5-5' => [4, 20],
        'claude-sonnet-5-5' => [2, 10],
        'claude-haiku-5-5' => [0.10, 0.50],
    ];

    public static function for(?User $user = null): array
    {
        $saved = ($user ?? Auth::user())?->ai_settings ?? [];

        return collect(self::DEFAULTS)->map(fn ($group, $key) => array_replace($group, array_intersect_key($saved[$key] ?? [], $group)))->all();
    }

    public static function on(string $automation): bool
    {
        return (bool) self::for()['automations'][$automation];
    }

    /** Estimated US$ for a call; unknown models are priced as the app's main model. */
    public static function cost(?string $model, int $input, int $output): float
    {
        $price = self::PRICES[$model ?? config('services.anthropic.model')] ?? self::PRICES['claude-opus-5-5'];

        return ($input * $price[0] + $output * $price[1]) / 1_000_000;
    }

    /** The user's writing preferences, for the AI methods that write (added to the system prompt). */
    public static function prompt(string $action): string
    {
        if (! Auth::hasUser()) {
            return '';
        }
        $w = self::for()['writing'];
        $summary = [
            'short' => 'Professional summaries: short, 2-3 sentences.',
            'balanced' => 'Professional summaries: 3-4 sentences, balancing skills and experience.',
            'achievements' => 'Professional summaries: lead with real, stated achievements and results.',
        ][$w['summary_style']];
        $tone = [
            'formal' => 'Letters and emails: a formal, respectful tone.',
            'warm' => 'Letters and emails: a warm, friendly but professional tone.',
            'direct' => 'Letters and emails: a direct, confident tone with no filler.',
        ][$w['letter_tone']];
        // Cover letters get their tone and length directly (JobAi::letter), so they're not here.

        return match ($action) {
            'writeSummary' => "\nThe user's preference: {$summary}",
            // Whole resumes: also their length, for the page count chosen on My Resume (0.5 in margins).
            'tailor', 'writeResume' => "\nThe user's preference: {$summary}\nLength: the resume must fit exactly "
                .($n = (int) $w['resume_pages']).($n === 1 ? ' page' : ' pages').' of short bond paper (Letter) with 0.5 in margins, about '.($n * 450).' words'
                .($n === 1 ? ': keep only the strongest, most relevant points.' : ': use the room for more detail, but never pad.').' Never drop a true fact the job asks for, and never add one.',
            'application', 'reply' => "\nThe user's preference: {$tone}",
            default => '',
        };
    }
}
