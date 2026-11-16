<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Applications: new job emails come in from Gmail every hour. Runs with `php artisan schedule:work`
// (development) or a cron job calling `php artisan schedule:run` every minute (server).
Schedule::command('app:sync-gmail')->hourly()->withoutOverlapping();
