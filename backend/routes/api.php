<?php

use App\Http\Controllers\Api\GuideController;
use App\Http\Controllers\Api\QuranLinkerController;
use App\Http\Controllers\Api\ZakatController;
use App\Http\Controllers\Auth\AuthController;
use App\Http\Controllers\BookmarkController;
use App\Http\Controllers\MosqueFacilityController;
use App\Http\Controllers\ReadingController;
use App\Http\Controllers\TajweedController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Public routes
|--------------------------------------------------------------------------
*/

// Auth
Route::post('/login', [AuthController::class, 'login']);
Route::post('/register', [AuthController::class, 'register']);
Route::post('/logout', [AuthController::class, 'logout']);

// Quran linker
Route::get('/quran/cross-references', [QuranLinkerController::class, 'getCrossReferences']);
Route::get('/quran/topics', [QuranLinkerController::class, 'getTopics']);
Route::get('/quran/search/topics', [QuranLinkerController::class, 'searchTopics']);
Route::get('/quran/prophets', [QuranLinkerController::class, 'getProphets']);
Route::get('/quran/figures', [QuranLinkerController::class, 'getFigures']);
Route::get('/quran/linker', [QuranLinkerController::class, 'getLinks']);

// Mosques
Route::get('/mosques/facilities', [MosqueFacilityController::class, 'index']);

// Zakat + guide
Route::get('/zakat/prices', [ZakatController::class, 'prices'])->middleware('throttle:30,1');
Route::post('/guide/chat', [GuideController::class, 'chat'])->middleware('throttle:20,1');

// Tajweed: guests can practise; attempts are saved only for logged-in users.
// analyze   = record-then-check, live-token = signed token for the live WebSocket session
Route::post('/tajweed/analyze', [TajweedController::class, 'analyze'])->middleware('throttle:20,1');
Route::post('/tajweed/live-token', [TajweedController::class, 'liveToken'])->middleware('throttle:30,1');

/*
|--------------------------------------------------------------------------
| Protected routes (Sanctum)
|--------------------------------------------------------------------------
*/

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/user', [AuthController::class, 'user']);

    // Bookmarks
    Route::get('/bookmarks/full', [BookmarkController::class, 'indexFull']);
    Route::get('/bookmarks', [BookmarkController::class, 'index']);
    Route::post('/bookmarks', [BookmarkController::class, 'store']);
    Route::delete('/bookmarks/{verse_key}', [BookmarkController::class, 'destroy'])
        ->where('verse_key', '.*');

    // Reading position
    Route::get('/last-read', [ReadingController::class, 'lastRead']);
    Route::post('/last-read', [ReadingController::class, 'save']);

    // Mosques (write)
    Route::post('/mosques/facilities', [MosqueFacilityController::class, 'store']);

    // Tajweed history
    Route::get('/tajweed/attempts', [TajweedController::class, 'attempts']);
});