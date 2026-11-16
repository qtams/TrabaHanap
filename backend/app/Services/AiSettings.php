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
        'writing' => ['default_resume_id' => null, 'summary_style' => 'balanced', 'letter_tone' => 'warm', 'letter_length' => 'standard'],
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
        $length = [
            'short' => 'Cover letters: short, about 150 words.',
            'standard' => 'Cover letters: about 250 words.',
            'long' => 'Cover letters: about 350 words.',
        ][$w['letter_length']];

        return match ($action) {
            'writeSummary', 'tailor', 'writeResume' => "\nThe user's preference: {$summary}",
            'coverLetter' => "\nThe user's preferences: {$tone} {$length}",
            'application', 'reply' => "\nThe user's preference: {$tone}",
            default => '',
        };
    }
}
