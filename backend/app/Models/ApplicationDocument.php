<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;

/** An extra file kept with an application (certificate, portfolio, signed offer…). */
class ApplicationDocument extends Model
{
    use BelongsToUser;

    protected $fillable = ['user_id', 'application_id', 'name', 'file_path', 'mime_type', 'file_size'];

    protected $hidden = ['file_path'];

    protected static function booted(): void
    {
        static::deleted(fn (ApplicationDocument $doc) => Storage::disk('local')->delete($doc->file_path));
    }
}
