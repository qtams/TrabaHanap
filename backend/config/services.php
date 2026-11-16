<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
        // Reading job emails from Gmail (Applications sync): many short, simple calls.
        'email_model' => env('ANTHROPIC_EMAIL_MODEL', 'claude-haiku-5-5'),
        // Claude bills in US$; AI Settings shows costs in pesos at this rate (update it now and then).
        'usd_to_php' => (float) env('ANTHROPIC_USD_TO_PHP', 58),
    ],

    // Gmail and Google Calendar (Integrations). OAuth client from Google Cloud Console; the redirect URI
    // must be listed there exactly. It goes through the Vite proxy so the SPA's session cookie is sent.
    'google' => [
        'client_id' => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        'redirect' => env('GOOGLE_REDIRECT_URI', 'http://localhost:5173/api/oauth/google/callback'),
    ],

    'frontend_url' => env('FRONTEND_URL', 'http://localhost:5173'),

    // Company career boards the AI Job Finder always searches, e.g. "greenhouse:gitlab,lever:palantir".
    'job_boards' => env('JOB_BOARDS', ''),

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

];
