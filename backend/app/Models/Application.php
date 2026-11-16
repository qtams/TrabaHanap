<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A job the user applied for (added by hand, from Job Finder, or found in Gmail). */
class Application extends Model
{
    use BelongsToUser;

    // declined: the user turned the job or offer down. ("Job closed" is not tracked.)
    public const STATUSES = ['submitted', 'pending', 'under_review', 'assessment', 'interview', 'offer', 'declined', 'rejected'];

    // Where the user applied: the job boards, AI Job Finder's sources (himalayas … lever), or directly.
    public const METHODS = ['jobstreet', 'indeed', 'himalayas', 'remotive', 'greenhouse', 'lever', 'company_site', 'email', 'referral', 'other'];

    protected $fillable = [
        'user_id', 'job_posting_id', 'company', 'company_website', 'location', 'recruiter_name', 'recruiter_email', 'recruiter_phone',
        'position', 'job_description', 'salary_text', 'employment_type', 'posting_url',
        'applied_at', 'method', 'source', 'status', 'resume_id', 'cover_letter', 'screening_answers', 'reference_number', 'archived_at', 'starred', 'seen_at',
    ];

    protected function casts(): array
    {
        return ['applied_at' => 'date:Y-m-d', 'archived_at' => 'datetime', 'starred' => 'boolean', 'seen_at' => 'datetime'];
    }

    public function events(): HasMany
    {
        return $this->hasMany(ApplicationEvent::class)->orderBy('occurred_at')->orderBy('id');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(ApplicationDocument::class)->latest('id');
    }

    public function resume(): BelongsTo
    {
        return $this->belongsTo(Resume::class)->select(['id', 'title', 'file_name']);
    }

    /** Add a timeline entry. */
    public function log(string $type, string $title, ?string $detail = null, $at = null, array $email = []): ApplicationEvent
    {
        return $this->events()->create([
            'type' => $type, 'title' => $title, 'detail' => $detail, 'occurred_at' => $at ?? now(),
            'gmail_message_id' => $email['id'] ?? null, 'gmail_thread_id' => $email['thread'] ?? null,
            'email' => isset($email['subject']) ? ['subject' => $email['subject'], 'from' => $email['from'] ?? null] : null,
        ]);
    }
}
