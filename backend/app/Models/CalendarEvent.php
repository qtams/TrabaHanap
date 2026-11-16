<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** An event the user added in Calendar. Interviews live in Interview; Google's own events aren't stored. */
class CalendarEvent extends Model
{
    use BelongsToUser;

    public const KINDS = ['interview', 'hr_interview', 'assessment', 'recruiter_meeting', 'follow_up', 'deadline', 'personal'];

    protected $fillable = [
        'user_id', 'application_id', 'kind', 'title', 'company', 'position', 'starts_at', 'ends_at', 'all_day',
        'location', 'meeting_link', 'description', 'reminder_minutes', 'google_event_id',
    ];

    protected function casts(): array
    {
        return ['starts_at' => 'datetime', 'ends_at' => 'datetime', 'all_day' => 'boolean', 'reminder_minutes' => 'integer'];
    }
}
