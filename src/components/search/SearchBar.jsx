
import React, {
  useState,
  useEffect,
  useRef,
  useContext,
  useCallback,
} from "react";

import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import {
  RiMicLine,
  RiMicFill,
  RiSearchLine,
  RiCloseLine,
  RiBookReadLine,
  RiFileTextLine,
  RiLoader4Line,
  RiErrorWarningLine,
} from "@remixicon/react";

import {
  getChapterSuggestions,
  getJuzSuggestions,
  searchQuran,
  fetchSpecificVerse,
} from "../../api/quranApi";

import { ThemeContext } from "../../context/ThemeContext";

const INITIAL_RESULTS = {
  surahs: [],
  juz: [],
  ayahs: [],
  jump: null,
};

const SearchBar = ({
  allChapters = [],
  onSearch,
  onInputChange,
}) => {
  const { theme } = useContext(ThemeContext);
  const { t } = useTranslation();

  const navigate = useNavigate();

  const searchRef = useRef(null);
  const recognitionRef = useRef(null);
  const requestIdRef = useRef(0);

  const [query, setQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");

  const [results, setResults] = useState(INITIAL_RESULTS);

  // --------------------------------------------------
  // VOICE SEARCH
  // --------------------------------------------------

  const stopVoiceSearch = useCallback(() => {
    const recognition = recognitionRef.current;

    if (recognition) {
      try {
        recognition.stop();
      } catch (error) {
        console.warn("Voice recognition stop:", error);
      }
    }

    setIsListening(false);
  }, []);

  const handleVoiceSearch = useCallback(() => {
    // If already listening, stop recognition.
    if (recognitionRef.current) {
      stopVoiceSearch();
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceError(
        "Voice search is not supported in this browser. Please use a supported version of Chrome or Edge."
      );
      return;
    }

    setVoiceError("");

    try {
      const recognition = new SpeechRecognition();

      recognition.lang = "ar-SA";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognitionRef.current = recognition;

      recognition.onstart = () => {
        setIsListening(true);
        setShowSuggestions(true);
      };

      recognition.onresult = (event) => {
        let transcript = "";

        for (
          let i = event.resultIndex;
          i < event.results.length;
          i++
        ) {
          transcript += event.results[i][0].transcript;
        }

        if (transcript.trim()) {
          setQuery(transcript.trim());
          onInputChange?.(transcript.trim());
          setShowSuggestions(true);
        }
      };

      recognition.onerror = (event) => {
        console.error("Voice search error:", event.error);

        const messages = {
          "not-allowed":
            "Microphone permission was denied. Please allow microphone access.",
          "service-not-allowed":
            "Voice recognition service is not available.",
          "no-speech":
            "No speech was detected. Please try again.",
          "audio-capture":
            "No microphone was detected.",
          network:
            "A network error occurred during voice recognition.",
          aborted:
            "",
        };

        setVoiceError(
          messages[event.error] ??
            "Voice recognition failed. Please try again."
        );

        setIsListening(false);
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognition.start();
    } catch (error) {
      console.error("Unable to start voice search:", error);

      setVoiceError(
        "Unable to start voice search. Please try again."
      );

      setIsListening(false);
      recognitionRef.current = null;
    }
  }, [onInputChange, stopVoiceSearch]);

  // Stop microphone when the component unmounts.
  useEffect(() => {
    return () => {
      const recognition = recognitionRef.current;

      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.onstart = null;

        try {
          recognition.abort();
        } catch (error) {
          console.warn("Recognition cleanup:", error);
        }

        recognitionRef.current = null;
      }
    };
  }, []);

  // --------------------------------------------------
  // CLICK OUTSIDE + ESCAPE
  // --------------------------------------------------

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(event.target)
      ) {
        setShowSuggestions(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setShowSuggestions(false);
      }
    };

    document.addEventListener(
      "mousedown",
      handleClickOutside
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, []);

  // --------------------------------------------------
  // SEARCH ENGINE
  // --------------------------------------------------

  useEffect(() => {
    const trimmed = query.trim();

    const requestId = ++requestIdRef.current;

    if (!trimmed) {
      setResults(INITIAL_RESULTS);
      setIsSearching(false);
      return;
    }

    const timeoutId = setTimeout(async () => {
      if (requestId !== requestIdRef.current) return;

      setIsSearching(true);

      try {
        const normalized = trimmed.toLowerCase();

        // Supports:
        // 2:255
        // 2 255
        const verseMatch = normalized.match(
          /^(\d{1,3})\s*[:\s]\s*(\d{1,3})$/
        );

        let jumpResult = null;

        // Exact verse navigation.
        if (verseMatch) {
          const surahId = Number(verseMatch[1]);
          const verseNumber = Number(verseMatch[2]);

          if (
            surahId >= 1 &&
            surahId <= 114 &&
            verseNumber >= 1
          ) {
            const verseKey = `${surahId}:${verseNumber}`;

            jumpResult = await fetchSpecificVerse(verseKey);
          }
        }

        // Local Surah suggestions.
        let localSurahs = getChapterSuggestions(
          allChapters,
          trimmed
        );

        if (
          normalized === "surah" ||
          normalized === "surat"
        ) {
          localSurahs = allChapters.slice(0, 10);
        }

        // Local Juz suggestions.
        const localJuz = getJuzSuggestions(trimmed);

        const isNavigationSearch =
          localSurahs.length > 0 ||
          localJuz.length > 0 ||
          Boolean(jumpResult);

        // Search Quran translations and Ayahs.
        let apiAyahs = [];

        if (
          !isNavigationSearch &&
          normalized.length > 2
        ) {
          const response = await searchQuran(trimmed);

          apiAyahs = Array.isArray(response)
            ? response.slice(0, 5)
            : [];
        }

        // Ignore outdated API responses.
        if (requestId !== requestIdRef.current) {
          return;
        }

        setResults({
          surahs: Array.isArray(localSurahs)
            ? localSurahs
            : [],

          juz: Array.isArray(localJuz)
            ? localJuz
            : [],

          ayahs: apiAyahs,
          jump: jumpResult,
        });
      } catch (error) {
        console.error("Quran Search Error:", error);

        if (requestId === requestIdRef.current) {
          setResults(INITIAL_RESULTS);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setIsSearching(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [query, allChapters]);

  // --------------------------------------------------
  // INPUT HANDLERS
  // --------------------------------------------------

  const handleInputChange = (event) => {
    const value = event.target.value;

    setQuery(value);
    setShowSuggestions(true);
    setVoiceError("");

    onInputChange?.(value);
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    if (!query.trim()) return;

    stopVoiceSearch();
    setShowSuggestions(false);

    onSearch?.(query.trim());
  };

  // --------------------------------------------------
  // NAVIGATION
  // --------------------------------------------------

  const handleNavigate = (path) => {
    stopVoiceSearch();

    navigate(path);

    setShowSuggestions(false);
    setQuery("");
    setResults(INITIAL_RESULTS);

    onInputChange?.("");
  };

  // --------------------------------------------------
  // CLEAR SEARCH
  // --------------------------------------------------

  const handleClear = () => {
    stopVoiceSearch();

    setQuery("");
    setVoiceError("");
    setResults(INITIAL_RESULTS);
    setShowSuggestions(false);

    onInputChange?.("");
  };

  // --------------------------------------------------
  // SEARCH RESULT HELPERS
  // --------------------------------------------------

  const handleVerseNavigate = (verseKey) => {
    if (!verseKey || typeof verseKey !== "string") return;

    const match = verseKey.match(
      /^(\d{1,3}):(\d{1,3})$/
    );

    if (!match) return;

    const [, surahId, verseNumber] = match;

    handleNavigate(
      `/surah/${surahId}/${verseNumber}`
    );
  };

  const hasResults =
    Boolean(results.jump) ||
    results.surahs.length > 0 ||
    results.juz.length > 0 ||
    results.ayahs.length > 0;

  const showEmptyState =
    showSuggestions &&
    query.trim().length > 2 &&
    !isSearching &&
    !hasResults;

  // --------------------------------------------------
  // UI
  // --------------------------------------------------

  return (
    <div
      ref={searchRef}
      data-theme={theme}
      className="relative z-20 w-full"
    >
      <form
        onSubmit={handleSubmit}
        className="relative group"
        role="search"
      >
        {/* LEFT SEARCH / LOADING ICON */}

        <div className="absolute inset-y-0 left-4 sm:left-5 flex items-center pointer-events-none">
          {isSearching ? (
            <RiLoader4Line
              className="animate-spin theme-accent"
              size={20}
            />
          ) : (
            <RiSearchLine
              size={20}
              className="theme-muted"
            />
          )}
        </div>

        {/* SEARCH INPUT */}

        <input
          type="text"
          value={query}
          onFocus={() => setShowSuggestions(true)}
          onChange={handleInputChange}
          autoComplete="off"
          placeholder={
            isListening
              ? t("home.listening", "Listening...")
              : t(
                  "home.searchPlaceholder",
                  "Search Surah, Juz, Ayah, or topic..."
                )
          }
          aria-label={t(
            "home.searchPlaceholder",
            "Search Surah, Juz, Ayah, or topic..."
          )}
          aria-expanded={showSuggestions && (hasResults || showEmptyState)}
          aria-haspopup="listbox"
          className={`w-full min-h-[48px] sm:min-h-[56px]
            py-3.5 sm:py-4
            pl-12 sm:pl-14
            pr-24 sm:pr-28
            rounded-full shadow-lg
            focus:shadow-xl outline-none
            text-sm sm:text-base md:text-lg
            transition-all border
            bg-theme-input theme-text
            ${
              isListening
                ? "border-gold ring-2 ring-[var(--gold)]"
                : "border-theme"
            }`}
        />

        {/* RIGHT CONTROLS */}

        <div className="absolute inset-y-0 right-3 sm:right-4 flex items-center gap-1.5 sm:gap-2">

          {/* CLEAR BUTTON */}

          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search query"
              className="p-2 rounded-full transition-colors cursor-pointer theme-muted hover:theme-text"
            >
              <RiCloseLine size={20} />
            </button>
          )}

          {/* VOICE SEARCH BUTTON */}

          <button
            type="button"
            onClick={handleVoiceSearch}
            aria-label={
              isListening
                ? "Stop voice search"
                : "Start voice search"
            }
            aria-pressed={isListening}
            className={`p-2 sm:p-2.5 rounded-full transition-all cursor-pointer ${
              isListening
                ? "bg-accent animate-pulse"
                : "bg-accent-soft theme-accent hover:scale-105"
            }`}
          >
            {isListening ? (
              <RiMicFill size={20} />
            ) : (
              <RiMicLine size={20} />
            )}
          </button>
        </div>
      </form>

      {/* VOICE SEARCH ERROR */}

      {voiceError && (
        <div
          role="alert"
          className="flex items-center gap-2 mt-2 px-4 text-sm text-red-500"
        >
          <RiErrorWarningLine size={17} />
          <span>{voiceError}</span>
        </div>
      )}

      {/* SEARCH SUGGESTIONS DROPDOWN */}

      {showSuggestions && hasResults && (
        <div
          className="absolute top-full left-0 right-0 mt-2
            rounded-2xl shadow-2xl
            border border-theme
            bg-theme-card theme-text
            overflow-hidden
            max-h-[65vh] sm:max-h-[480px]
            overflow-y-auto z-30"
          style={{
            backgroundColor: "var(--bg-card)",
          }}
        >

          {/* EXACT VERSE MATCH */}

          {results.jump && (
            <div className="border-b border-theme">
              <div className="px-4 sm:px-6 py-2.5
                text-[11px] font-bold uppercase
                tracking-widest flex justify-between
                bg-theme-soft theme-gold"
              >
                <span>Exact Verse Match</span>

                <span className="hidden sm:inline text-[10px]">
                  Click to Jump
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  handleVerseNavigate(
                    results.jump.verse_key
                  )
                }
                className="w-full text-left px-4 sm:px-6 py-4
                  cursor-pointer transition-colors
                  bg-theme-card hover:bg-theme-soft"
              >
                <p
                  dir="rtl"
                  className="text-right font-arabic
                    text-xl sm:text-2xl
                    leading-loose theme-text"
                >
                  {results.jump.text_uthmani}
                </p>

                <p className="text-xs sm:text-sm mt-2 italic theme-muted">
                  {results.jump.translations?.[0]?.text}

                  <span className="font-bold not-italic ml-2 theme-gold">
                    ({results.jump.verse_key})
                  </span>
                </p>
              </button>
            </div>
          )}

          {/* SURAHS */}

          {results.surahs.length > 0 && (
            <div>
              <div className="px-4 sm:px-6 py-2.5
                text-[11px] font-bold uppercase
                tracking-widest bg-theme-soft theme-muted"
              >
                Surahs
              </div>

              {results.surahs.map((surah) => (
                <button
                  type="button"
                  key={surah.id}
                  onClick={() =>
                    handleNavigate(`/surah/${surah.id}`)
                  }
                  className="w-full text-left
                    flex items-center justify-between
                    gap-4 px-4 sm:px-6 py-3.5
                    cursor-pointer transition-colors
                    border-b last:border-b-0
                    border-theme bg-theme-card
                    hover:bg-theme-soft"
                >
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    <RiBookReadLine
                      size={18}
                      className="shrink-0 theme-accent"
                    />

                    <div className="min-w-0">
                      <p className="font-bold text-sm sm:text-base truncate theme-text">
                        {surah.id}. {surah.name_simple}
                      </p>

                      <p className="text-xs truncate theme-muted">
                        {surah.translated_name?.name}
                      </p>
                    </div>
                  </div>

                  <p
                    dir="rtl"
                    className="font-arabic text-xl sm:text-2xl shrink-0 theme-text"
                  >
                    {surah.name_arabic}
                  </p>
                </button>
              ))}
            </div>
          )}

          {/* JUZ */}

          {results.juz.length > 0 && (
            <div className="border-t border-theme">
              <div className="px-4 sm:px-6 py-2.5
                text-[11px] font-bold uppercase
                tracking-widest bg-theme-soft theme-muted"
              >
                Juz
              </div>

              {results.juz.map((juzItem) => (
                <button
                  type="button"
                  key={juzItem.id}
                  onClick={() =>
                    handleNavigate(`/juz/${juzItem.id}`)
                  }
                  className="w-full text-left
                    flex items-center gap-3 sm:gap-4
                    px-4 sm:px-6 py-3.5
                    cursor-pointer transition-colors
                    border-b last:border-b-0
                    border-theme bg-theme-card
                    hover:bg-theme-soft"
                >
                  <RiBookReadLine
                    size={18}
                    className="shrink-0 theme-gold"
                  />

                  <div>
                    <p className="font-bold text-sm sm:text-base theme-text">
                      {juzItem.name}
                    </p>

                    <p className="text-xs theme-muted">
                      Quran Section
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* AYAH / TRANSLATION RESULTS */}

          {results.ayahs.length > 0 && (
            <div className="border-t border-theme">
              <div className="px-4 sm:px-6 py-2.5
                text-[11px] font-bold uppercase
                tracking-widest bg-theme-soft theme-muted"
              >
                Translation Results
              </div>

              {results.ayahs.map((ayah, idx) => (
                <button
                  type="button"
                  key={
                    ayah.verse_key
                      ? `${ayah.verse_key}-${idx}`
                      : idx
                  }
                  onClick={() =>
                    handleVerseNavigate(ayah.verse_key)
                  }
                  className="w-full text-left
                    px-4 sm:px-6 py-3.5
                    cursor-pointer transition-colors
                    border-b last:border-b-0
                    border-theme bg-theme-card
                    hover:bg-theme-soft"
                >
                  <div className="flex items-center gap-2 mb-1.5 theme-gold">
                    <RiFileTextLine size={16} />

                    <span className="text-xs font-black">
                      {ayah.verse_key}
                    </span>
                  </div>

                  <p
                    dir="rtl"
                    className="text-right font-arabic
                      text-base sm:text-lg
                      line-clamp-1 mb-1.5 theme-text"
                  >
                    {ayah.text}
                  </p>

                  <p className="text-xs line-clamp-1 italic theme-muted">
                    {ayah.translations?.[0]?.text || ""}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* EMPTY SEARCH STATE */}

      {showEmptyState && (
        <div
          className="absolute top-full left-0 right-0 mt-2
            rounded-2xl shadow-xl border border-theme
            bg-theme-card theme-text p-5 z-30"
          style={{
            backgroundColor: "var(--bg-card)",
          }}
        >
          <div className="flex items-center gap-3">
            <RiSearchLine
              size={20}
              className="theme-muted"
            />

            <div>
              <p className="font-semibold text-sm">
                No results found
              </p>

              <p className="text-xs theme-muted mt-1">
                Try searching for a Surah, Juz, verse number, or Quranic topic.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SearchBar;
