<?php

use App\Http\Controllers\Api\IntegrationController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// Google sends the browser back here after sign-in (a full page load, so a web route with the session).
// Under /api so the Vite dev proxy forwards it with the SPA's cookie.
Route::get('/api/oauth/google/callback', [IntegrationController::class, 'callback']);
