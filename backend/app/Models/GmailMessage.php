<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** A Gmail message the application sync already read, so it is never sent to the AI twice. */
class GmailMessage extends Model
{
    use BelongsToUser;

    protected $fillable = ['user_id', 'message_id', 'kind', 'application_id'];
}
