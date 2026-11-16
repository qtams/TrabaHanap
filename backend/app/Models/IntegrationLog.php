<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/** One call to an outside service (Claude, Gmail, Calendar): ok or failed, and Claude's token use. */
class IntegrationLog extends Model
{
    use BelongsToUser;

    protected $fillable = ['user_id', 'service', 'action', 'ok', 'message', 'input_tokens', 'output_tokens', 'model'];

    protected function casts(): array
    {
        return ['ok' => 'boolean'];
    }

    public static function record(string $service, string $action, bool $ok, ?string $message = null, array $tokens = [], ?string $model = null): void
    {
        static::create([
            'model' => $model,
            'service' => $service, 'action' => $action, 'ok' => $ok,
            'message' => $message === null ? null : Str::limit($message, 490),
            'input_tokens' => $tokens[0] ?? null, 'output_tokens' => $tokens[1] ?? null,
        ]);
    }
}
