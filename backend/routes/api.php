<?php

use App\Http\Controllers\Api\AiSettingsController;
use App\Http\Controllers\Api\AnalyticsController;
use App\Http\Controllers\Api\ApplicationController;
use App\Http\Controllers\Api\AssistantController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CalendarController;
use App\Http\Controllers\Api\CoverLetterController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\IntegrationController;
use App\Http\Controllers\Api\InterviewController;
use App\Http\Controllers\Api\JobFinderController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\ProfileController;
use App\Http\Controllers\Api\ResumeController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

// Lets the frontend check the API is up: GET /api/health
Route::get('/health', fn () => ['status' => 'ok']);

// Sign-in (frontend: src/pages/auth). The SPA first calls GET /sanctum/csrf-cookie.
Route::post('/login', [AuthController::class, 'login']);

// Everything else needs a signed-in user.
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/me', [AuthController::class, 'me']);
    Route::put('/me', [AuthController::class, 'updateMe']);
    Route::post('/logout', [AuthController::class, 'logout']);

    // Users module (frontend: src/pages/users). Admins only.
    Route::apiResource('users', UserController::class)->except('show')->middleware('admin');

    // Resume module (frontend: src/pages/resume). AI routes call Claude and can take up to a minute.
    Route::apiResource('resumes', ResumeController::class);
    Route::post('/resumes/{resume}/file', [ResumeController::class, 'replaceFile']);
    Route::get('/resumes/{resume}/file', [ResumeController::class, 'file']);
    Route::post('/resumes/{resume}/extract', [ResumeController::class, 'extract']);
    Route::post('/resumes/{resume}/analyze', [ResumeController::class, 'analyze']);
    Route::post('/resumes/{resume}/tailor', [ResumeController::class, 'tailor']);
    Route::post('/resumes/{resume}/improve', [ResumeController::class, 'improve']); // a stronger rewrite, as a new version
    Route::post('/resume-builder', [ResumeController::class, 'build']); // no resume yet: written from the profile

    // Cover Letters (frontend: src/pages/coverLetters). Writing and rewriting call Claude.
    Route::apiResource('cover-letters', CoverLetterController::class)->parameters(['cover-letters' => 'letter']);
    Route::post('/cover-letters/{letter}/rewrite', [CoverLetterController::class, 'rewrite']);

    // Professional profile (frontend: src/pages/profile). Still one shared profile: per-user data is next.
    Route::get('/profile', [ProfileController::class, 'show']);
    Route::put('/profile', [ProfileController::class, 'update']);
    Route::post('/profile/import/{resume}', [ProfileController::class, 'importFromResume']);
    Route::post('/profile/summary', [ProfileController::class, 'writeSummary']);

    // AI Job Finder (frontend: src/pages/jobs). Sources: app/Services/JobSources.
    Route::get('/job-sources', [JobFinderController::class, 'sources']);
    Route::post('/job-search', [JobFinderController::class, 'search']);
    Route::get('/job-searches', [JobFinderController::class, 'searches']);
    Route::get('/job-searches/{search}', [JobFinderController::class, 'showSearch']);
    Route::patch('/job-searches/{search}', [JobFinderController::class, 'updateSearch']);
    Route::delete('/job-searches/{search}', [JobFinderController::class, 'destroySearch']);
    Route::get('/jobs', [JobFinderController::class, 'jobs']);
    Route::get('/jobs/{job}', [JobFinderController::class, 'show']);
    Route::post('/jobs/{job}/save', [JobFinderController::class, 'save']);
    Route::delete('/jobs/{job}/save', [JobFinderController::class, 'unsave']);
    Route::post('/jobs/{job}/analyze', [JobFinderController::class, 'analyze']);
    Route::post('/jobs/{job}/compatibility', [JobFinderController::class, 'compatibility']);
    Route::post('/jobs/{job}/compare', [JobFinderController::class, 'compare']);
    Route::post('/jobs/{job}/cover-letter', [JobFinderController::class, 'coverLetter']);

    // Applications (frontend: src/pages/applications). Sync reads JobStreet / Indeed emails from Gmail.
    Route::get('/applications/sync', [ApplicationController::class, 'syncStatus']);
    Route::post('/applications/sync', [ApplicationController::class, 'sync']);
    Route::post('/jobs/{job}/application', [ApplicationController::class, 'fromJob']);
    Route::apiResource('applications', ApplicationController::class);
    Route::post('/applications/{application}/notes', [ApplicationController::class, 'addNote']);
    Route::delete('/applications/{application}/events/{event}', [ApplicationController::class, 'deleteEvent']);
    Route::post('/applications/{application}/documents', [ApplicationController::class, 'uploadDocument']);
    Route::get('/applications/{application}/documents/{document}', [ApplicationController::class, 'downloadDocument']);
    Route::delete('/applications/{application}/documents/{document}', [ApplicationController::class, 'deleteDocument']);

    // The bell in the header (components/Header.jsx).
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::post('/notifications/seen', [NotificationController::class, 'seenAll']);

    // Gmail Assistant (frontend: src/pages/assistant). Replies are sent only from the user's Send.
    Route::get('/assistant', [AssistantController::class, 'index']);
    Route::get('/assistant/summary', [AssistantController::class, 'summary']);
    Route::get('/assistant/drafts', [AssistantController::class, 'drafts']);
    Route::get('/assistant/sync', [AssistantController::class, 'syncStatus']);
    Route::post('/assistant/sync', [AssistantController::class, 'sync']);
    Route::get('/assistant/threads/{thread}', [AssistantController::class, 'show']);
    Route::post('/assistant/threads/{thread}/generate', [AssistantController::class, 'generate']);
    Route::put('/assistant/threads/{thread}/draft', [AssistantController::class, 'saveDraft']);
    Route::post('/assistant/threads/{thread}/gmail-draft', [AssistantController::class, 'gmailDraft']);
    Route::post('/assistant/threads/{thread}/send', [AssistantController::class, 'send']);
    Route::post('/assistant/threads/{thread}/done', [AssistantController::class, 'markDone']);
    Route::patch('/assistant/threads/{thread}', [AssistantController::class, 'update']); // archive / delete (TrabaHanap only)
    Route::post('/assistant/compose/generate', [AssistantController::class, 'composeGenerate']);
    Route::post('/assistant/compose/send', [AssistantController::class, 'composeSend']);

    // Interview Scheduler (frontend: src/pages/interviews). Interviews come from Gmail Assistant conversations.
    Route::post('/interviews/scan', [InterviewController::class, 'scan']);
    Route::apiResource('interviews', InterviewController::class);
    Route::post('/interviews/{interview}/availability', [InterviewController::class, 'availability']);
    Route::post('/interviews/{interview}/confirm', [InterviewController::class, 'confirm']);
    Route::post('/interviews/{interview}/calendar', [InterviewController::class, 'calendar']);
    Route::post('/interviews/{interview}/prepare', [InterviewController::class, 'prepare']);
    Route::post('/interviews/{interview}/research', [InterviewController::class, 'research']);
    Route::post('/interviews/{interview}/{action}', [InterviewController::class, 'act'])->whereIn('action', ['request-other', 'reschedule', 'cancel']);

    // Calendar (frontend: src/pages/calendar): own events, confirmed interviews and Google Calendar in one feed.
    Route::get('/calendar', [CalendarController::class, 'index']);
    Route::post('/calendar/events', [CalendarController::class, 'store']);
    Route::put('/calendar/events/{event}', [CalendarController::class, 'update']);
    Route::delete('/calendar/events/{event}', [CalendarController::class, 'destroy']);

    // Analytics (frontend: src/pages/analytics). ?from=&to=&company=&methods[]= filter applications and interviews.
    Route::get('/analytics', [AnalyticsController::class, 'index']);
    Route::post('/analytics/insights', [AnalyticsController::class, 'insights']);

    // Dashboard (frontend: src/pages/Dashboard.jsx): a summary of every module.
    Route::get('/dashboard', [DashboardController::class, 'index']);

    // AI Settings (frontend: src/pages/settings): automations, writing preferences, usage, activity.
    Route::get('/ai-settings', [AiSettingsController::class, 'show']);
    Route::put('/ai-settings', [AiSettingsController::class, 'update']);
    Route::get('/ai-settings/activity', [AiSettingsController::class, 'activity']);

    // Integrations (frontend: src/pages/integrations). Google OAuth returns via routes/web.php.
    Route::get('/integrations', [IntegrationController::class, 'index']);
    Route::get('/integrations/logs', [IntegrationController::class, 'logs']);
    Route::post('/integrations/claude/test', [IntegrationController::class, 'testClaude']);
    Route::put('/integrations/calendar', [IntegrationController::class, 'updateCalendar']);
    Route::put('/integrations/google-app', [IntegrationController::class, 'saveGoogleApp']);
    Route::delete('/integrations/google-app', [IntegrationController::class, 'removeGoogleApp']);
    Route::post('/integrations/{service}/connect', [IntegrationController::class, 'connect'])->whereIn('service', ['gmail', 'calendar']);
    Route::post('/integrations/{service}/check', [IntegrationController::class, 'check'])->whereIn('service', ['gmail', 'calendar']);
    Route::delete('/integrations/{service}', [IntegrationController::class, 'disconnect'])->whereIn('service', ['gmail', 'calendar']);
});
