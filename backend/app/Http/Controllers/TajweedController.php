<?php

namespace App\Http\Controllers;

use App\Models\TajweedAttempt;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class TajweedController extends Controller
{
    public function analyze(Request $request): JsonResponse
    {
        $data = $request->validate([
            'audio'    => ['required', 'file', 'max:20480'], // 20 MB
            'surah_id' => ['required', 'integer', 'between:1,114'],
            'verse_key' => ['required', 'regex:/^\d{1,3}:\d{1,3}$/'],
            'words'    => ['required', 'json'],
            'strict'   => ['sometimes', 'boolean'],
        ]);

        $file = $request->file('audio');
        $extension = $file->getClientOriginalExtension() ?: 'webm';

        try {
            $response = Http::timeout(120)
                ->attach('audio', file_get_contents($file->getRealPath()), "recitation.{$extension}")
                ->post(rtrim(config('services.tajweed.url'), '/') . '/analyze', [
                    'verse_key' => $data['verse_key'],
                    'words'     => $data['words'],
                    'strict'    => $request->boolean('strict') ? '1' : '0',
                ]);
        } catch (\Throwable $e) {
            Log::error('Tajweed service unreachable', ['error' => $e->getMessage()]);
            return response()->json(['message' => 'The tajweed checker is offline right now. Please try again later.'], 503);
        }

        if ($response->failed()) {
            Log::error('Tajweed service error', ['status' => $response->status(), 'body' => $response->body()]);
            return response()->json([
                'message' => 'The tajweed checker could not process this recording.',
                // The real reason is only exposed while APP_DEBUG=true
                'detail'  => config('app.debug') ? ($response->json('detail') ?? $response->body()) : null,
            ], 502);
        }

        $result = $response->json();

        // The route is public, so ask the sanctum guard explicitly who (if anyone) is logged in.
        $user = $request->user('sanctum');

        if ($user) {
            TajweedAttempt::create([
                'user_id'   => $user->id,
                'surah_id'  => $data['surah_id'],
                'verse_key' => $data['verse_key'],
                'score'     => (int) ($result['score'] ?? 0),
                'result'    => $result,
            ]);
        }

        return response()->json($result);
    }

    /**
     * Live recitation: give the browser a short-lived, signed token and the WebSocket address
     * of the Python service. The service checks the signature, so only visitors who went
     * through this site can open a live session.
     */
    public function liveToken(Request $request): JsonResponse
    {
        $secret = (string) config('services.tajweed.secret');
        $user   = $request->user('sanctum');

        $payload = json_encode([
            'exp' => time() + 120,                 // valid for two minutes
            'uid' => $user?->id,
            'n'   => Str::random(8),
        ]);

        $b64 = rtrim(strtr(base64_encode($payload), '+/', '-_'), '=');
        $sig = rtrim(strtr(base64_encode(hash_hmac('sha256', $b64, $secret, true)), '+/', '-_'), '=');

        return response()->json([
            'url'   => config('services.tajweed.ws_url'),
            'token' => "{$b64}.{$sig}",
        ]);
    }

    /** Optional: the logged-in user's recent attempts for one surah. */
    public function attempts(Request $request): JsonResponse
    {
        $request->validate(['surah_id' => ['required', 'integer', 'between:1,114']]);

        return response()->json(
            TajweedAttempt::where('user_id', $request->user()->id)
                ->where('surah_id', $request->integer('surah_id'))
                ->latest()
                ->limit(50)
                ->get(['id', 'verse_key', 'score', 'created_at'])
        );
    }
}