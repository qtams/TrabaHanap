<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** A user's connected Google service (gmail | calendar), with its own OAuth tokens. */
class Integration extends Model
{
    use BelongsToUser;

    protected $fillable = [
        'user_id', 'service', 'email', 'scopes', 'access_token', 'refresh_token', 'expires_at',
        'status', 'settings', 'connected_at', 'last_checked_at', 'last_synced_at',
    ];

    // Tokens never leave the server.
    protected $hidden = ['access_token', 'refresh_token'];

    protected function casts(): array
    {
        return [
            'scopes' => 'array',
            'settings' => 'array',
            'access_token' => 'encrypted',
            'refresh_token' => 'encrypted',
            'expires_at' => 'datetime',
            'connected_at' => 'datetime',
            'last_checked_at' => 'datetime',
            'last_synced_at' => 'datetime',
        ];
    }
}
