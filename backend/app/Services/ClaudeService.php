<?php

namespace App\Services;

use Anthropic\Client;
use App\Models\IntegrationLog;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Shared Claude plumbing for the AI services (ResumeAi, JobAi): one structured-output call
 * that returns a plain array matching the given JSON schema.
 */
abstract class ClaudeService
{
    protected const STR = ['type' => 'string'];
    protected const NSTR = ['type' => ['string', 'null']];
    protected const STRS = ['type' => 'array', 'items' => self::STR];

    private ?Client $client = null;

    // Built on first use, so a missing key only fails the AI calls themselves.
    private function client(): Client
    {
        $key = config('services.anthropic.key');
        if (! $key) {
            throw new HttpException(503, 'ANTHROPIC_API_KEY is not set in backend/.env.');
        }

        return $this->client ??= new Client(apiKey: $key);
    }

    /** $model: a cheaper model for simple, high-volume work (e.g. reading job emails); default the app's model. */
    protected function ask(string $system, array $content, array $schema, string $effort = 'medium', ?string $model = null): array
    {
        set_time_limit(300); // Claude can take a while; php artisan serve defaults to 30s
        // Usage log (Integrations page): named after the AI method that called ask(), e.g. "analyze".
        $action = debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 2)[1]['function'] ?? 'ask';
        $model ??= config('services.anthropic.model');
        // Server-side refusal fallback exists for Opus / Sonnet / Fable, not Haiku (null = not sent).
        $fallback = ! str_contains($model, 'haiku');

        try {
            $message = $this->client()->beta->messages->create(
                model: $model,
                maxTokens: 16000,
                system: $system.AiSettings::prompt($action)."\nWhen a text field has no value, use an empty string.",
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: ['effort' => $effort, 'format' => ['type' => 'json_schema', 'schema' => self::withoutNullableStrings($schema)]],
                // If the model declines for policy reasons, the API retries on its default fallback model.
                betas: $fallback ? ['server-side-fallback-2026-07-01'] : null,
                fallbacks: $fallback ? 'default' : null,
            );
        } catch (\Throwable $e) {
            IntegrationLog::record('claude', $action, false, $e->getMessage(), model: $model);
            throw $e;
        }
        $ok = ! in_array($message->stopReason, ['refusal', 'max_tokens'], true);
        IntegrationLog::record('claude', $action, $ok, $ok ? null : "Stopped: {$message->stopReason}", [$message->usage->inputTokens, $message->usage->outputTokens], $model);

        if ($message->stopReason === 'refusal') {
            throw new HttpException(422, 'Claude declined this request.');
        }
        if ($message->stopReason === 'max_tokens') {
            throw new HttpException(422, 'The input is too long to process in one pass.');
        }

        foreach ($message->content as $block) {
            if ($block->type === 'text') {
                return self::emptyToNull(json_decode($block->text, true, flags: JSON_THROW_ON_ERROR), $schema);
            }
        }

        throw new RuntimeException('Claude returned no text.');
    }

    /**
     * Plain-text answer that may search the web (Claude's web_search server tool).
     * Not structured: JSON output can't be combined with web search citations.
     *
     * @return array{text: string, sources: list<array{url: string, title: ?string}>}
     */
    protected function searchWeb(string $system, string $prompt, int $maxSearches = 5): array
    {
        set_time_limit(300);
        $action = debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 2)[1]['function'] ?? 'searchWeb';
        $model = config('services.anthropic.model');
        $messages = [['role' => 'user', 'content' => $prompt]];
        $blocks = [];

        try {
            // pause_turn: the server's search loop hit its limit; resend to let it continue (at most 3 rounds).
            for ($round = 0; $round < 3; $round++) {
                $message = $this->client()->beta->messages->create(
                    model: $model,
                    maxTokens: 8000,
                    system: $system.AiSettings::prompt($action),
                    messages: $messages,
                    tools: [['type' => 'web_search_20260209', 'name' => 'web_search', 'maxUses' => $maxSearches, 'userLocation' => ['type' => 'approximate', 'country' => 'PH']]],
                    outputConfig: ['effort' => 'low'],
                );
                IntegrationLog::record('claude', $action, $message->stopReason !== 'refusal', null, [$message->usage->inputTokens, $message->usage->outputTokens], $model);
                $blocks = [...$blocks, ...$message->content];
                if ($message->stopReason !== 'pause_turn') {
                    break;
                }
                $messages = [$messages[0], ['role' => 'assistant', 'content' => $message->content]];
            }
        } catch (\Throwable $e) {
            IntegrationLog::record('claude', $action, false, $e->getMessage(), model: $model);
            throw $e;
        }
        if ($message->stopReason === 'refusal') {
            throw new HttpException(422, 'Claude declined this request.');
        }

        $text = '';
        $sources = [];
        foreach ($blocks as $block) {
            if ($block->type !== 'text') {
                continue;
            }
            $text .= $block->text;
            foreach ($block->citations ?? [] as $c) {
                if (($c->type ?? null) === 'web_search_result_location') {
                    $sources[$c->url] ??= ['url' => $c->url, 'title' => $c->title];
                }
            }
        }

        return ['text' => trim($text), 'sources' => array_values($sources)];
    }

    // The API allows at most 16 union-typed fields per schema, so nullable strings (NSTR) are sent
    // as plain strings, and an empty string in the answer becomes null again (emptyToNull).
    private static function withoutNullableStrings(array $schema): array
    {
        if (($schema['type'] ?? null) === self::NSTR['type']) {
            return self::STR;
        }
        foreach (['properties', 'items'] as $key) {
            if (isset($schema[$key])) {
                $schema[$key] = $key === 'items'
                    ? self::withoutNullableStrings($schema[$key])
                    : array_map(self::withoutNullableStrings(...), $schema[$key]);
            }
        }

        return $schema;
    }

    private static function emptyToNull(mixed $value, array $schema): mixed
    {
        if (($schema['type'] ?? null) === self::NSTR['type']) {
            return is_string($value) && trim($value) === '' ? null : $value;
        }
        if (is_array($value) && isset($schema['properties'])) {
            foreach ($schema['properties'] as $key => $sub) {
                if (array_key_exists($key, $value)) {
                    $value[$key] = self::emptyToNull($value[$key], $sub);
                }
            }
        } elseif (is_array($value) && isset($schema['items'])) {
            $value = array_map(fn ($item) => self::emptyToNull($item, $schema['items']), $value);
        }

        return $value;
    }

    // Structured outputs: every property required, nullable where optional.
    protected static function object(array $properties): array
    {
        return ['type' => 'object', 'additionalProperties' => false, 'required' => array_keys($properties), 'properties' => $properties];
    }
}
