<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\ApplicationController as Apps;
use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\EmailThread;

/** The bell in the header: employer replies and new applications not opened yet, and drafts to approve. */
class NotificationController extends Controller
{
    public function index()
    {
        if (! \App\Services\AiSettings::on('notifications')) {
            return ['items' => [], 'counts' => ['replies' => 0, 'applications' => 0, 'drafts' => 0], 'unseen' => 0, 'off' => true];
        }
        $replies = EmailThread::shown()->whereNull('seen_at');
        $apps = Application::whereNull('archived_at')->whereNull('seen_at');

        $items = collect()
            ->concat((clone $replies)->latest('last_message_at')->limit(15)->get()->map(fn ($t) => [
                'type' => 'reply', 'id' => $t->id, 'at' => $t->last_message_at,
                'title' => $t->sender_name ?: ($t->company ?: $t->sender_email), 'text' => $t->summary ?: $t->subject,
                'needs_reply' => $t->needs_reply, 'link' => "/gmail-assistant?thread={$t->id}",
            ]))
            ->concat((clone $apps)->latest('updated_at')->limit(15)->get()->map(fn ($a) => [
                'type' => 'application', 'id' => $a->id, 'at' => $a->updated_at,
                'title' => $a->company, 'text' => $a->position.', '.(Apps::STATUS_LABELS[$a->status] ?? $a->status),
                'status' => $a->status, 'link' => "/applications?open={$a->id}",
            ]))
            ->sortByDesc('at')->values()->take(20);

        $counts = ['replies' => (clone $replies)->count(), 'applications' => (clone $apps)->count(), 'drafts' => EmailThread::shown()->whereNotNull('draft')->count()];

        return ['items' => $items, 'counts' => $counts, 'unseen' => $counts['replies'] + $counts['applications']];
    }

    // "Mark all as seen" in the bell.
    public function seenAll()
    {
        EmailThread::whereNull('seen_at')->update(['seen_at' => now()]);
        Application::whereNull('seen_at')->update(['seen_at' => now()]);

        return response()->noContent();
    }
}
