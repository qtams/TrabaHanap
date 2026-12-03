<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A cover letter for one job: written by the AI from a resume, then edited by the user. */
class CoverLetter extends Model
{
    use BelongsToUser;

    public const PAPERS = ['letter', 'a4', 'legal'];

    protected $fillable = [
        'user_id', 'application_id', 'job_posting_id', 'resume_id', 'company', 'position', 'job_description',
        'body', 'add_if_true', 'tone', 'length', 'paper',
    ];

    protected function casts(): array
    {
        return ['add_if_true' => 'array'];
    }

    public function application(): BelongsTo
    {
        return $this->belongsTo(Application::class)->select(['id', 'company', 'position', 'status']);
    }

    public function resume(): BelongsTo
    {
        return $this->belongsTo(Resume::class)->select(['id', 'title', 'file_name']);
    }
}
