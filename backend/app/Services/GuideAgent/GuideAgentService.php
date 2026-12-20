<?php

namespace App\Services\GuideAgent;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class GuideAgentService
{
    /**
     * Gemini 3.x models think by default, which can mean a very slow first byte.
     * "low" keeps chat answers fast. (Gemini 2.5 Flash uses thinkingBudget = 0 instead.)
     */
    protected string $thinkingLevel = 'low';

    /** Max seconds for the whole request across all models/retries. */
    protected int $totalBudgetSeconds = 45;

    /** Max seconds for a single HTTP call to Gemini. */
    protected int $perRequestTimeoutSeconds = 15;

    /** How long identical first-turn questions are cached. */
    protected int $cacheMinutes = 60;

    /**
     * Site routes available for React Router navigation.
     */
    protected array $siteRoutes = [
        [
            'path'        => '/',
            'title'       => 'Home Page',
            'description' => 'Main landing page, daily Ramadan/Fasting cards, and quick overview.',
        ],
        [
            'path'        => '/quran',
            'title'       => 'Quran Book Reader',
            'description' => 'Read the Holy Quran page-by-page in book view.',
        ],
        [
            'path'        => '/quran-explorer',
            'title'       => 'Quran & Prophetic Explorer',
            'description' => 'Explore Prophets stories, Thematic Explorer, and Quran cross-references.',
        ],
        [
            'path'        => '/tajweed',
            'title'       => 'Tajweed Practice',
            'description' => 'Interactive Quran pronunciation, articulation points, and Tajweed recitation practice.',
        ],
        [
            'path'        => '/surah/12',
            'title'       => 'Surah Yusuf (Story of Prophet Yusuf)',
            'description' => 'Read Surah Yusuf (Chapter 12) with translation, audio recitation, and verse links.',
        ],
        [
            'path'        => '/hadith',
            'title'       => 'Hadith Collection',
            'description' => 'Browse authentic Hadith books, chapters, and topics like patience, prayer, and character.',
        ],
        [
            'path'        => '/prayer-times',
            'title'       => 'Prayer Times',
            'description' => 'Daily Salah timings (Fajr, Dhuhr, Asr, Maghrib, Isha) based on user location.',
        ],
        [
            'path'        => '/mosques',
            'title'       => 'Mosque Finder',
            'description' => 'Find nearby mosques, Qibla direction, distances, and mosque facilities.',
        ],
        [
            'path'        => '/zakat',
            'title'       => 'Zakat Calculator',
            'description' => 'Calculate Zakat on gold, silver, cash, and assets using live metal prices.',
        ],
        [
            'path'        => '/supplications',
            'title'       => 'Supplications (Duas)',
            'description' => 'Daily authentic Duas and remembrances.',
        ],
        [
            'path'        => '/fasting',
            'title'       => 'Fasting Hub',
            'description' => 'Suhoor, Iftar, and voluntary/Ramadan fasting guidance.',
        ],
        [
            'path'        => '/search',
            'title'       => 'Global Search',
            'description' => 'Search verses, Surahs, and topics across the Quran.',
        ],
        [
            'path'        => '/bookmarks',
            'title'       => 'Bookmarks',
            'description' => 'Saved Quran verses and study bookmarks.',
        ],
    ];

    public function ask(string $message, array $history = [], string $dbContext = ''): array
    {
        $apiKey = config('services.gemini.api_key');

        if (empty($apiKey)) {
            return $this->fallbackResponse('Gemini API key is not configured on the server.');
        }

        // Cache first-turn questions (same question + same DB context = same answer).
        $cacheKey = empty($history)
            ? 'guide:' . md5(mb_strtolower(trim($message)) . '|' . md5($dbContext))
            : null;

        if ($cacheKey) {
            $hit = Cache::get($cacheKey);
            if (is_array($hit)) {
                return $hit;
            }
        }

        // Headroom above our own budget so we always return JSON before PHP kills the request.
        @set_time_limit($this->totalBudgetSeconds + 15);

        $deadline = microtime(true) + $this->totalBudgetSeconds;
        $payload  = $this->buildPayload($message, $history, $dbContext);

        foreach ($this->candidateModels() as $model) {
            // Up to 2 tries per model, only retrying on 429/500/503.
            for ($try = 1; $try <= 2; $try++) {
                $remaining = $deadline - microtime(true);
                if ($remaining < 4) {
                    break 2; // out of time budget
                }

                $timeout = (int) max(1, min($this->perRequestTimeoutSeconds, floor($remaining)));

                [$status, $data] = $this->callModel($apiKey, $model, $payload, $timeout);

                if ($status === 'ok') {
                    if ($cacheKey) {
                        Cache::put($cacheKey, $data, now()->addMinutes($this->cacheMinutes));
                    }

                    return $data;
                }

                if ($status === 'retry') {
                    usleep(500 * 1000);
                    continue; // retry the same model once
                }

                if ($status === 'fatal') {
                    break 2; // auth errors etc. will not fix themselves
                }

                continue 2; // 'next': move on to the next model
            }
        }

        // Never leave the user with nothing: route them locally by keyword.
        return $this->localFallback($message);
    }

    /**
     * Primary model first, then the comma-separated fallbacks from config.
     */
    protected function candidateModels(): array
    {
        $primary   = (string) config('services.gemini.model', 'gemini-2.5-flash');
        $fallbacks = array_map('trim', explode(',', (string) config('services.gemini.fallback', '')));

        return array_values(array_unique(array_filter([$primary, ...$fallbacks])));
    }

    /**
     * Make one Gemini call.
     *
     * @return array{0:string,1:?array} status is one of: ok | retry | next | fatal
     */
    protected function callModel(string $apiKey, string $model, array $payload, int $timeout): array
    {
        $started = microtime(true);

        try {
            $url = "https://generativelanguage.googleapis.com/v1beta/models/{$model}:generateContent";

            $response = Http::withHeaders(['x-goog-api-key' => $apiKey])
                ->withOptions(['force_ip_resolve' => 'v4']) // avoids stalled IPv6 routes
                ->connectTimeout(5)
                ->timeout($timeout)
                ->post($url, $this->payloadForModel($payload, $model));

            $elapsedMs = (int) round((microtime(true) - $started) * 1000);

            if ($response->successful()) {
                $json    = $response->json();
                $rawText = $this->extractText($json);
                $parsed  = json_decode($rawText, true);

                if (is_array($parsed) && trim((string) ($parsed['answer'] ?? '')) !== '') {
                    Log::info("Gemini Guide OK ({$model}) in {$elapsedMs}ms");

                    return ['ok', $this->normalizeResponse($parsed)];
                }

                Log::warning("Gemini Guide model {$model} returned unusable output ({$elapsedMs}ms)", [
                    'finishReason' => data_get($json, 'candidates.0.finishReason'),
                    'blockReason'  => data_get($json, 'promptFeedback.blockReason'),
                    'raw'          => mb_substr($rawText, 0, 500),
                ]);

                return ['next', null];
            }

            $status = $response->status();
            Log::warning("Gemini Guide model {$model} returned {$status} ({$elapsedMs}ms)", [
                'body' => mb_substr($response->body(), 0, 1000),
            ]);

            // Bad model ID (404) or rejected payload (400): try the next model.
            if (in_array($status, [400, 404], true)) {
                return ['next', null];
            }

            // Transient: retry the same model once.
            if (in_array($status, [429, 500, 503], true)) {
                return ['retry', null];
            }

            // 401/403 and anything else will not fix themselves.
            return ['fatal', null];
        } catch (\Throwable $e) {
            $elapsedMs = (int) round((microtime(true) - $started) * 1000);
            Log::error("Gemini Guide Exception ({$model}, {$elapsedMs}ms): " . $e->getMessage());

            // Timeouts/connection errors: retrying the same model rarely helps.
            return ['next', null];
        }
    }

    /**
     * Add model-specific settings. Unsupported thinking settings cause a 400,
     * so they are only added for the model families that accept them.
     */
    protected function payloadForModel(array $payload, string $model): array
    {
        if (str_starts_with($model, 'gemini-3')) {
            $payload['generationConfig']['thinkingConfig'] = [
                'thinkingLevel' => $this->thinkingLevel,
            ];
        } elseif (str_starts_with($model, 'gemini-2.5-flash')) {
            // Turn thinking off: the biggest latency win for simple Q&A.
            // (gemini-2.5-pro cannot disable thinking, so it is excluded here.)
            $payload['generationConfig']['thinkingConfig'] = [
                'thinkingBudget' => 0,
            ];
        }

        return $payload;
    }

    /**
     * Build the full Gemini request payload.
     */
    protected function buildPayload(string $message, array $history, string $dbContext): array
    {
        $routesJson     = json_encode($this->siteRoutes, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        $cleanDbContext = trim($dbContext) !== '' ? $dbContext : 'No specific database records matched.';

        $systemInstruction = <<<PROMPT
You are "The Guide", an empathetic, knowledgeable Islamic Q&A assistant and Website Navigator for a Quran & Islamic Web App.

Your responsibilities:
1. Answer Islamic questions accurately, respectfully, and concisely using authentic Quranic verses and Hadith references when applicable. Never fabricate Hadith numbers, Quran verse numbers, or citations.
2. Act as a smart Website Navigator: whenever the user asks where to find a feature, prophet story, tajweed practice, prayer times, zakat calculator, hadith topic, or mosque finder on this website, select the single best matching `path` from AVAILABLE SITE ROUTES below (for example: `/surah/12` or `/quran-explorer` for Prophet Yusuf, `/tajweed` for Tajweed Practice, `/mosques` for mosques/Qibla, `/prayer-times` for prayer times, `/zakat` for zakat, `/hadith` for hadith).
  - Set `navigation.has_route` to `true` when a route in AVAILABLE SITE ROUTES matches or helps the user.
  - Set `navigation.auto_navigate` to `true` ONLY when the user asks where to go, wants to open/find a page/feature/story on the site, or asks a navigation-intent question. Otherwise set `navigation.auto_navigate` to `false`.
  - Never invent a `path` that is not in AVAILABLE SITE ROUTES.
3. Ground your answer in DATABASE CONTEXT below whenever relevant records exist, and include relevant verse/story/reference labels in `citations`.
4. Format every Quran citation exactly as "Surah <Name> <surah number>:<ayah or ayah range>", for example "Surah Al-Baqarah 2:50" or "Surah Ash-Shu'ara 26:61-66". Always include the numeric surah:ayah so it can be linked.

AVAILABLE SITE ROUTES:
{$routesJson}

DATABASE CONTEXT:
{$cleanDbContext}
PROMPT;

        $contents = [];
        foreach (array_slice($history, -6) as $turn) {
            $role = $turn['role'] ?? '';
            $text = trim((string) ($turn['text'] ?? ''));

            if ($text !== '' && in_array($role, ['user', 'assistant'], true)) {
                $contents[] = [
                    'role'  => $role === 'assistant' ? 'model' : 'user',
                    'parts' => [['text' => $text]],
                ];
            }
        }

        $contents[] = [
            'role'  => 'user',
            'parts' => [['text' => $message]],
        ];

        return [
            'system_instruction' => [
                'parts' => [['text' => $systemInstruction]],
            ],
            'contents' => $contents,
            'generationConfig' => [
                'temperature'      => 0.35,
                'maxOutputTokens'  => 4096,
                'responseMimeType' => 'application/json',
                'responseSchema'   => [
                    'type'       => 'OBJECT',
                    'properties' => [
                        'answer' => [
                            'type'        => 'STRING',
                            'description' => 'Clear, respectful, accurate response to the user.',
                        ],
                        'navigation' => [
                            'type'       => 'OBJECT',
                            'properties' => [
                                'has_route'     => ['type' => 'BOOLEAN'],
                                'auto_navigate' => ['type' => 'BOOLEAN'],
                                'path'          => ['type' => 'STRING'],
                                'label'         => ['type' => 'STRING'],
                            ],
                            'required' => ['has_route', 'auto_navigate', 'path', 'label'],
                        ],
                        'citations' => [
                            'type'  => 'ARRAY',
                            'items' => ['type' => 'STRING'],
                        ],
                    ],
                    'required' => ['answer', 'navigation', 'citations'],
                ],
            ],
        ];
    }

    /**
     * Join all non-thinking text parts from a Gemini response.
     */
    protected function extractText(?array $json): string
    {
        $parts = data_get($json, 'candidates.0.content.parts', []);

        if (!is_array($parts)) {
            return '';
        }

        $text = '';
        foreach ($parts as $part) {
            if (!empty($part['thought'])) {
                continue;
            }
            $text .= (string) ($part['text'] ?? '');
        }

        return $text;
    }

    protected function normalizeResponse(array $parsed): array
    {
        $allowedPaths = array_column($this->siteRoutes, 'path');
        $routeTitles  = array_column($this->siteRoutes, 'title', 'path');

        $rawNav  = is_array($parsed['navigation'] ?? null) ? $parsed['navigation'] : [];
        $rawPath = trim((string) ($rawNav['path'] ?? ''));

        $validPath = in_array($rawPath, $allowedPaths, true) ? $rawPath : '';
        $hasRoute  = $validPath !== '' && (bool) ($rawNav['has_route'] ?? true);

        $label = trim((string) ($rawNav['label'] ?? ''));
        if ($hasRoute && $label === '') {
            $label = $routeTitles[$validPath] ?? $validPath;
        }

        $citations = [];
        if (is_array($parsed['citations'] ?? null)) {
            foreach ($parsed['citations'] as $item) {
                $clean = trim((string) $item);
                if ($clean !== '') {
                    $citations[] = $clean;
                }
            }
        }

        $citations = array_values(array_unique($citations));

        return [
            'answer' => trim((string) $parsed['answer']),
            'navigation' => [
                'has_route'     => $hasRoute,
                'auto_navigate' => $hasRoute && (bool) ($rawNav['auto_navigate'] ?? false),
                'path'          => $hasRoute ? $validPath : '',
                'label'         => $hasRoute ? $label : '',
            ],
            'citations'      => $citations,
            'citation_links' => $this->buildCitationLinks($citations),
        ];
    }

    /**
     * Turn citation labels into links.
     *
     * Links are built by parsing the surah:ayah numbers out of the label,
     * never taken from the model, so a made-up URL cannot get through.
     * Hadith and unparseable labels come back with empty path/url (plain chip).
     */
    protected function buildCitationLinks(array $citations): array
    {
        $links = [];

        foreach ($citations as $label) {
            $link = ['label' => $label, 'path' => '', 'url' => ''];

            $looksLikeHadith = (bool) preg_match(
                '/hadith|bukhari|muslim|tirmidhi|abu\s*dawud|nasa.?i|ibn\s*majah|malik|ahmad|riyad|nawawi|mishkat/i',
                $label
            );
            $looksLikeQuran = (bool) preg_match('/surah|sura\b|quran|qur.an|ayah|ayat|verse/i', $label);

            if (
                ($looksLikeQuran || !$looksLikeHadith) &&
                preg_match('/(\d{1,3})\s*:\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/u', $label, $m)
            ) {
                $surah = (int) $m[1];
                $start = (int) $m[2];
                $end   = isset($m[3]) ? (int) $m[3] : $start;

                // 114 surahs; the longest (Al-Baqarah) has 286 ayat
                if ($surah >= 1 && $surah <= 114 && $start >= 1 && $end >= $start && $end <= 286) {
                    $link['path'] = "/surah/{$surah}?ayah={$start}";
                    $link['url']  = "https://quran.com/{$surah}/{$start}" . ($end > $start ? "-{$end}" : '');
                }
            }

            $links[] = $link;
        }

        return $links;
    }

    /**
     * Used when every model fails: match the message to a site route by keyword,
     * so the user still gets somewhere useful instead of an error.
     */
    protected function localFallback(string $message): array
    {
        // Order matters: more specific routes come before generic ones.
        $aliases = [
            '/surah/12'       => ['yusuf', 'yousuf', 'joseph'],
            '/tajweed'        => ['tajweed', 'tajwid', 'pronunciation', 'recitation'],
            '/hadith'         => ['hadith', 'hadees', 'sunnah', 'bukhari', 'muslim'],
            '/prayer-times'   => ['prayer', 'salah', 'salat', 'namaz', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha'],
            '/mosques'        => ['mosque', 'masjid', 'qibla', 'kaaba'],
            '/zakat'          => ['zakat', 'zakah'],
            '/supplications'  => ['dua', 'duas', 'supplication', 'dhikr', 'azkar'],
            '/fasting'        => ['fasting', 'roza', 'suhoor', 'iftar', 'ramadan', 'sehri'],
            '/quran-explorer' => ['prophet', 'prophets', 'story', 'stories', 'theme', 'thematic'],
            '/bookmarks'      => ['bookmark', 'bookmarks', 'saved'],
            '/quran'          => ['quran', 'read'],
            '/search'         => ['search', 'find'],
        ];

        $text   = mb_strtolower($message);
        $titles = array_column($this->siteRoutes, 'title', 'path');

        foreach ($aliases as $path => $words) {
            foreach ($words as $word) {
                if (preg_match('/\b' . preg_quote($word, '/') . '/u', $text)) {
                    return [
                        'answer' => 'The AI assistant is a bit slow right now, but this page should help with that.',
                        'navigation' => [
                            'has_route'     => true,
                            'auto_navigate' => false,
                            'path'          => $path,
                            'label'         => $titles[$path] ?? $path,
                        ],
                        'citations'      => [],
                        'citation_links' => [],
                    ];
                }
            }
        }

        return $this->fallbackResponse('The AI service is temporarily busy. Please try again in a few seconds.');
    }

    protected function fallbackResponse(string $message): array
    {
        return [
            'answer' => $message,
            'navigation' => [
                'has_route'     => false,
                'auto_navigate' => false,
                'path'          => '',
                'label'         => '',
            ],
            'citations'      => [],
            'citation_links' => [],
        ];
    }
}