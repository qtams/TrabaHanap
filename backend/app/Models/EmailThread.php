<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A Gmail conversation with an employer or recruiter, as the Gmail Assistant shows it. */
class EmailThread extends Model
{
    use BelongsToUser;

    public const CATEGORIES = ['interview', 'confirmation', 'assessment', 'follow_up', 'rejection', 'offer', 'other'];

    protected $fillable = [
        'user_id', 'thread_id', 'history_id', 'relevant', 'subject', 'category', 'sender_name', 'sender_email', 'company', 'position',
        'summary', 'requested_action', 'interview_date', 'interview_time', 'meeting_link', 'deadline', 'needs_reply',
        'analyzed_message_id', 'draft', 'draft_notes', 'gmail_draft_id', 'last_message_at', 'application_id', 'archived_at', 'deleted_at', 'seen_at', 'last_from_me', 'interview_scanned_at',
    ];

    protected function casts(): array
    {
        return ['relevant' => 'boolean', 'needs_reply' => 'boolean', 'draft_notes' => 'array', 'last_message_at' => 'datetime', 'archived_at' => 'datetime', 'deleted_at' => 'datetime', 'seen_at' => 'datetime', 'last_from_me' => 'boolean'];
    }

    /** What the inbox shows: real employer conversations the user hasn't deleted (archived or not). */
    public function scopeShown($query, bool $archived = false)
    {
        $excluded = \App\Services\AiSettings::for()['email']['excluded_categories']; // left out in AI Settings

        return $query->where('relevant', true)->whereNull('deleted_at')->when($excluded, fn ($q) => $q->whereNotIn('category', $excluded))->when($archived, fn ($q) => $q->whereNotNull('archived_at'), fn ($q) => $q->whereNull('archived_at'));
    }

    public function messages(): HasMany
    {
        return $this->hasMany(EmailMessage::class)->orderBy('sent_at')->orderBy('id');
    }
}
