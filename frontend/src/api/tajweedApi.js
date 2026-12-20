import quranApi from "./quranApi";
import api from "../lib/axios";

export const WORD_AUDIO_CDN = "https://audio.qurancdn.com/";

/* ------------------------------------------------------------------ */
/* Verses with words + tajweed-coloured text                          */
/* ------------------------------------------------------------------ */

export const fetchTajweedVerses = async (chapterId) => {
  const response = await quranApi.get(`/verses/by_chapter/${chapterId}`, {
    params: {
      language: "en",
      words: true,
      word_fields: "text_uthmani",
      fields: "text_uthmani,text_uthmani_tajweed,verse_key",
      per_page: 300, // Al-Baqarah (286 verses) is the longest surah
    },
  });
  return response.data.verses;
};

/**
 * Splits Quran.com's tajweed markup into one entry per word.
 * Input looks like:  <tajweed class=ghunnah>نّ</tajweed> ... <span class=end>١</span>
 * Returns [{ html, rules }] or null when the count doesn't match the words
 * (the UI then falls back to plain, uncoloured text).
 */
export const splitTajweedWords = (markup, expectedCount) => {
  if (!markup) return null;

  const cleaned = markup
    .replace(/<span class=end>.*?<\/span>/g, "")
    // protect the space inside opening tags so we only split on real word gaps
    .replace(/<(tajweed|span) class=/g, "<$1\u0001class=")
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/\u0001/g, " "));

  if (tokens.length !== expectedCount) return null;

  return tokens.map((html) => ({
    html,
    rules: [...html.matchAll(/class=([a-z_]+)/g)].map((m) => m[1]),
  }));
};

/* ------------------------------------------------------------------ */
/* Reference recitation with word timings                             */
/* ------------------------------------------------------------------ */

const timingCache = new Map();

/**
 * Full-chapter audio + per-verse word segments. Used for the
 * "Listen to Correct" highlight and as the reference for duration checks.
 */
export const fetchChapterTimings = async (reciterId, chapterId) => {
  const cacheKey = `${reciterId}:${chapterId}`;
  if (timingCache.has(cacheKey)) return timingCache.get(cacheKey);

  try {
    const response = await quranApi.get(`/chapter_recitations/${reciterId}/${chapterId}`, {
      params: { segments: true },
    });
    const file = response.data?.audio_file;
    if (!file?.audio_url) return null;

    const audioUrl = /^https?:\/\//.test(file.audio_url)
      ? file.audio_url
      : `https://verses.quran.com/${file.audio_url.replace(/^\/+/, "")}`;

    const value = { audioUrl, timings: file.verse_timings || [] };
    timingCache.set(cacheKey, value);
    return value;
  } catch (err) {
    console.error("Chapter timing error:", err?.response?.status || err.message);
    return null;
  }
};

/* ------------------------------------------------------------------ */
/* Send the recording to Laravel                                      */
/* ------------------------------------------------------------------ */

export const analyzeRecitation = async ({ blob, surahId, verseKey, words, strict = false }) => {
  const ext = blob.type.includes("mp4") ? "m4a" : "webm";
  const form = new FormData();
  form.append("audio", blob, `recitation.${ext}`);
  form.append("surah_id", String(surahId));
  form.append("verse_key", verseKey);
  form.append("words", JSON.stringify(words));
  // strict = no hint about the expected words (used when practising a single word)
  form.append("strict", strict ? "1" : "0");

  const response = await api.post("/api/tajweed/analyze", form, { timeout: 120000 });
  return response.data;
};