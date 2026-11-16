<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** One email in a Gmail Assistant conversation (theirs or the user's). */
class EmailMessage extends Model
{
    use BelongsToUser;

    protected $fillable = ['user_id', 'email_thread_id', 'message_id', 'rfc_message_id', 'from_name', 'from_email', 'to', 'from_me', 'sent_at', 'body'];

    protected $hidden = ['rfc_message_id'];

    protected function casts(): array
    {
        return ['from_me' => 'boolean', 'sent_at' => 'datetime'];
    }
}
