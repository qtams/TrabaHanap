<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An interview: from an employer's invitation in Gmail, or added by hand. */
class Interview extends Model
{
    use BelongsToUser;

    // invited: offered, not confirmed yet. completed is set automatically once a confirmed one has passed.
    public const STATUSES = ['invited', 'confirmed', 'completed', 'cancelled'];

    public const TYPES = ['video', 'phone', 'onsite', 'assessment', 'other'];

    protected $fillable = [
        'user_id', 'email_thread_id', 'application_id', 'company', 'position', 'interviewer', 'recruiter_email', 'status',
        'starts_at', 'timezone', 'duration_minutes', 'type', 'meeting_link', 'location', 'options', 'rescheduled',
        'calendar_event_id', 'prep', 'research', 'notes',
    ];

    protected function casts(): array
    {
        return ['starts_at' => 'datetime', 'options' => 'array', 'prep' => 'array', 'research' => 'array'];
    }

    public function thread(): BelongsTo
    {
        return $this->belongsTo(EmailThread::class, 'email_thread_id');
    }

    public function application(): BelongsTo
    {
        return $this->belongsTo(Application::class);
    }

    /** Confirmed interviews that have ended become completed. */
    public static function completePast(): void
    {
        self::where('status', 'confirmed')->whereNotNull('starts_at')->get()
            ->filter(fn ($i) => $i->starts_at->copy()->addMinutes($i->duration_minutes)->isPast())
            ->each->update(['status' => 'completed']);
    }
}
