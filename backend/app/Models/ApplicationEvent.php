<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** One entry on an application's timeline (a status change, a note, or an email found in Gmail). */
class ApplicationEvent extends Model
{
    use BelongsToUser;

    protected $fillable = ['user_id', 'application_id', 'type', 'title', 'detail', 'occurred_at', 'gmail_message_id', 'gmail_thread_id', 'email'];

    protected function casts(): array
    {
        return ['occurred_at' => 'datetime', 'email' => 'array'];
    }
}
