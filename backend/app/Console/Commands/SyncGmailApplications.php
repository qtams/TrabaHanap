<?php

namespace App\Console\Commands;

use App\Models\Integration;
use App\Models\User;
use App\Services\AiSettings;
use App\Services\EmailAssistant;
use App\Services\GmailSync;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Auth;
use Throwable;

/**
 * Automatic Gmail sync for Applications (scheduled hourly in routes/console.php). Reads only new job
 * emails, for every user with Gmail connected who has synced by hand at least once (so the first,
 * bigger 90-day read always starts with the user's OK).
 */
class SyncGmailApplications extends Command
{
    protected $signature = 'app:sync-gmail';

    protected $description = 'Read new job emails from Gmail into Applications, for every connected user';

    private const MAX_BATCHES = 20; // per user per run (10 emails each): the rest waits for the next run

    public function handle(GmailSync $sync, EmailAssistant $assistant): int
    {
        $connections = Integration::withoutGlobalScopes()->where('service', 'gmail')->where('status', 'connected')->whereNotNull('last_synced_at')->get();

        foreach ($connections as $gmail) {
            $user = User::find($gmail->user_id);
            if (! $user?->isActive() || ! AiSettings::for($user)['automations']['gmail_sync']) {
                continue; // inactive, or the user turned off the hourly sync (AI Settings)
            }
            Auth::setUser($user); // per-user data (BelongsToUser) and logs follow the signed-in user
            $read = $created = 0;
            try {
                for ($i = 0; $i < self::MAX_BATCHES; $i++) {
                    $res = $sync->run();
                    $read += $res['read'];
                    $created += $res['created'];
                    if (! $res['remaining'] || ! $res['read']) {
                        break;
                    }
                }
                $this->info("{$user->username}: read {$read} emails, {$created} new applications.");

                // Gmail Assistant too, once the user has synced it by hand (first read: their OK).
                if (isset($gmail->fresh()->settings['assistant_synced_at'])) {
                    for ($i = 0; $i < self::MAX_BATCHES; $i++) {
                        $res = $assistant->run();
                        if (! $res['remaining'] || ! $res['read']) {
                            break;
                        }
                    }
                }
            } catch (Throwable $e) {
                $this->error("{$user->username}: {$e->getMessage()}"); // Google errors are in the Integration logs
            }
        }
        Auth::forgetUser();

        return self::SUCCESS;
    }
}
