import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCloseLine,
  RiHeadphoneLine,
  RiLoader4Line,
  RiMicLine,
  RiStopCircleLine,
} from "@remixicon/react";
import {
  WORD_AUDIO_CDN,
  analyzeRecitation,
  fetchChapterTimings,
  fetchTajweedVerses,
  splitTajweedWords,
} from "../../api/tajweedApi";
import useRecorder from "../../hooks/useRecorder";
import useLiveRecitation from "../../hooks/useLiveRecitation";
import RuleGuide from "./RuleGuide";
import { GUIDE, LEGEND_GROUPS, groupOfClass, labelOfClass } from "./tajweedRules";
import "./tajweed.css";

/* ------------------------------------------------------------------ */
/* Word states                                                        */
/* ------------------------------------------------------------------ */

// active = being pronounced now | correct | error = wrong word/sound | uncertain = not sure
// | skipped = skipped or not recited | pending = not reached yet
const STATE_STYLE = {
  active: "border-yellow-400 bg-yellow-300/40 ring-2 ring-yellow-400 shadow-lg scale-105",
  correct: "border-emerald-500/60 bg-emerald-500/15",
  error: "border-red-500/70 bg-red-500/15",
  uncertain: "border-amber-500/70 border-dashed bg-amber-500/10",
  skipped: "border-gray-400/60 bg-gray-400/20 opacity-60",
  pending: "border-theme bg-theme-soft",
};

const STATE_LABEL = {
  active: "Being pronounced now",
  correct: "Correct",
  error: "Incorrect",
  uncertain: "Not sure",
  skipped: "Skipped",
  pending: "Not recited yet",
};

const STATE_EXPLAIN = {
  active: "This is the word you are on.",
  correct: "Recognized and matched with the expected word.",
  error: "This word did not match what we expected.",
  uncertain:
    "Probably right, but we could not be sure (unclear sound or low confidence). This is not counted as a mistake.",
  skipped: "This word was skipped or not recited.",
  pending: "You have not reached this word yet.",
};

const STATE_LEGEND = [
  { id: "active", label: "Now", dot: "bg-yellow-400" },
  { id: "correct", label: "Correct", dot: "bg-emerald-500" },
  { id: "error", label: "Incorrect", dot: "bg-red-500" },
  { id: "uncertain", label: "Not sure", dot: "bg-amber-500" },
  { id: "skipped", label: "Skipped", dot: "bg-gray-400" },
];

const NOTICE_STYLE = {
  quiet: "border-amber-500/60 bg-amber-500/10",
  unclear: "border-amber-500/60 bg-amber-500/10",
  repeat: "border-sky-500/60 bg-sky-500/10",
  repeat_word: "border-sky-500/60 bg-sky-500/10",
  jump: "border-sky-500/60 bg-sky-500/10",
  skip: "border-sky-500/60 bg-sky-500/10",
  pause: "border-theme bg-theme-soft",
  info: "border-theme bg-theme-soft",
};

// How much to trust each kind of check (shown next to the issue)
const CHECK_TAG = {
  madd: "Estimated from timing",
  ghunnah: "Estimated from timing",
  qalqalah: "Experimental",
  makhraj: "Experimental",
};

// Segment rows are [position, start, end] or [index, position, start, end].
// Use the word position they carry, not their order in the array, because some
// words have no segment and counting by order would shift every highlight.
const parseSegments = (vt, wordCount) =>
  (vt.segments || []).map((s, i) => {
    const raw = s.length >= 4 ? s[1] : s[0];
    const pos = Number.isInteger(raw) && raw >= 1 && raw <= wordCount ? raw : i + 1;
    return { pos, start: s[s.length - 2], end: s[s.length - 1] };
  });

// Final analysis status -> word state
const stateFromResult = (r) => {
  if (r.status === "correct") return "correct";
  if (r.status === "check") return "uncertain";
  return r.heard ? "error" : "skipped";
};

const MIC_BLOCKED =
  "Microphone access was blocked. Allow the microphone in your browser settings and try again.";

const TajweedMode = ({ chapter, initialVerse = 1, reciterId = 7, onClose }) => {
  const recorder = useRecorder();
  const live = useLiveRecitation();

  const [verses, setVerses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [verseIdx, setVerseIdx] = useState(Math.max(0, Number(initialVerse) - 1));

  const [activeWord, setActiveWord] = useState(null); // highlight while listening to the reference
  const [isListening, setIsListening] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | starting | recording | analyzing | done
  const [mode, setMode] = useState("live"); // live | classic (record, then check)
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [showColors, setShowColors] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [infoMsg, setInfoMsg] = useState(null);
  const [guideGroup, setGuideGroup] = useState(null);
  const [highlightGroup, setHighlightGroup] = useState(null);
  const [practice, setPractice] = useState(null); // { position, phase, result, error }
  const guideRef = useRef(null);

  const audioRef = useRef(null);
  const rafRef = useRef(null);
  const abortRef = useRef(false);

  /* ---------------------------- data ---------------------------- */

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetchTajweedVerses(chapter.id)
      .then((data) => {
        if (cancelled) return;
        setVerses(data || []);
        setVerseIdx((i) => Math.min(i, Math.max(0, (data || []).length - 1)));
      })
      .catch(() => !cancelled && setLoadError("Could not load this surah. Check your connection and try again."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [chapter.id]);

  const verse = verses[verseIdx];

  const wordItems = useMemo(() => {
    if (!verse) return [];
    const words = (verse.words || []).filter((w) => w.char_type_name === "word");
    const tj = splitTajweedWords(verse.text_uthmani_tajweed, words.length);
    return words.map((w, i) => ({
      position: w.position,
      text: w.text_uthmani || w.text,
      html: tj ? tj[i].html : null,
      rules: tj ? tj[i].rules : [],
      translation: w.translation?.text,
      transliteration: w.transliteration?.text,
      audio: w.audio_url ? `${WORD_AUDIO_CDN}${w.audio_url}` : null,
    }));
  }, [verse]);

  const resultByPos = useMemo(
    () => Object.fromEntries((result?.words || []).map((w) => [w.position, w])),
    [result]
  );

  /* ---------------- word states (live, final, or reference) ---------------- */

  const liveRunning = live.status === "listening" || live.status === "finishing";

  // state of a word, without the "active" override
  const baseOf = useCallback(
    (pos) => {
      const r = resultByPos[pos];
      if (r && !liveRunning) return stateFromResult(r);
      return live.words[pos]?.status || "pending";
    },
    [resultByPos, live.words, liveRunning]
  );

  const currentActive = liveRunning ? live.active : isListening ? activeWord : null;

  const stats = useMemo(() => {
    const c = { correct: 0, error: 0, uncertain: 0, skipped: 0 };
    wordItems.forEach((w) => {
      const s = baseOf(w.position);
      if (c[s] !== undefined) c[s] += 1;
    });
    const graded = c.correct + c.error + c.uncertain + c.skipped;
    return { ...c, graded, accuracy: graded ? Math.round((100 * c.correct) / graded) : null };
  }, [wordItems, baseOf]);

  const showStats = phase !== "idle" && phase !== "starting" && (mode === "live" || result);

  /* ----------------------- rule guide helpers ----------------------- */

  const groupCounts = useMemo(() => {
    const counts = {};
    LEGEND_GROUPS.forEach((g) => {
      counts[g.id] = wordItems.filter((w) => w.rules.some((r) => g.classes.includes(r))).length;
    });
    return counts;
  }, [wordItems]);

  const highlightClasses = useMemo(
    () => LEGEND_GROUPS.find((g) => g.id === highlightGroup)?.classes || [],
    [highlightGroup]
  );

  const openGuide = useCallback((groupId) => {
    if (groupId && GUIDE[groupId]) setGuideGroup(groupId);
  }, []);

  useEffect(() => {
    if (guideGroup && guideRef.current) {
      guideRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [guideGroup]);

  // Keep the active word in view while following a long verse
  useEffect(() => {
    if (currentActive == null) return;
    document.getElementById(`tj-word-${currentActive}`)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [currentActive]);

  /* ------------------------- listening (reference) ------------------------- */

  const stopListening = useCallback(() => {
    abortRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.dispatchEvent(new Event("ended")); // unblocks the word-by-word fallback loop
    }
    audioRef.current = null;
    setActiveWord(null);
    setIsListening(false);
  }, []);

  const playWithSegments = (audioUrl, vt) => {
    const from = vt.timestamp_from;
    const to = vt.timestamp_to;
    const segs = parseSegments(vt, wordItems.length);
    // Segment times can be absolute (in the chapter file) or relative to the verse
    const offset = segs[0].start >= from - 100 ? 0 : from;

    const audio = new Audio(audioUrl);
    audioRef.current = audio;

    const finish = () => {
      cancelAnimationFrame(rafRef.current);
      audio.pause();
      setActiveWord(null);
      setIsListening(false);
    };

    const tick = () => {
      const ms = audio.currentTime * 1000;
      if (ms >= to || audio.ended) return finish();
      const seg = segs.find((s) => ms >= s.start + offset && ms < s.end + offset);
      if (seg) setActiveWord((prev) => (prev === seg.pos ? prev : seg.pos));
      rafRef.current = requestAnimationFrame(tick);
    };

    audio.addEventListener("loadedmetadata", () => {
      audio.currentTime = from / 1000;
      audio.play().then(() => (rafRef.current = requestAnimationFrame(tick))).catch(finish);
    });
    audio.addEventListener("error", finish);
  };

  const playWordByWord = async () => {
    abortRef.current = false;
    for (const w of wordItems) {
      if (abortRef.current) return;
      if (!w.audio) continue;
      setActiveWord(w.position);
      await new Promise((resolve) => {
        const a = new Audio(w.audio);
        audioRef.current = a;
        a.onended = resolve;
        a.onerror = resolve;
        a.play().catch(resolve);
      });
    }
    if (!abortRef.current) {
      setActiveWord(null);
      setIsListening(false);
    }
  };

  const handleListen = async () => {
    if (isListening) return stopListening();
    setErrorMsg(null);
    abortRef.current = false;
    setIsListening(true);

    const timing = await fetchChapterTimings(reciterId, chapter.id);
    const vt = timing?.timings.find((t) => t.verse_key === verse.verse_key);

    if (timing && vt?.segments?.length) playWithSegments(timing.audioUrl, vt);
    else playWordByWord();
  };

  /* ------------------------- reciting ------------------------- */

  // The words sent to the checker, with the reference reciter's word lengths (for madd / ghunnah)
  const buildWordsPayload = async () => {
    const timing = await fetchChapterTimings(reciterId, chapter.id);
    const vt = timing?.timings.find((t) => t.verse_key === verse.verse_key);
    const refByPos = {};
    if (vt?.segments) {
      parseSegments(vt, wordItems.length).forEach((s) => {
        refByPos[s.pos] = s.end - s.start;
      });
    }
    return wordItems.map((w) => ({
      position: w.position,
      text: w.text,
      rules: w.rules,
      ref_ms: refByPos[w.position] || null,
    }));
  };

  const handleStartReciting = async () => {
    stopListening();
    setPractice(null);
    setResult(null);
    setSelected(null);
    setErrorMsg(null);
    setInfoMsg(null);
    live.reset();
    setPhase("starting");

    const words = await buildWordsPayload();

    // 1) live tracking
    try {
      await live.start({ verseKey: verse.verse_key, words });
      setMode("live");
      setPhase("recording");
      return;
    } catch (err) {
      if (err?.code === "MIC") {
        setErrorMsg(MIC_BLOCKED);
        setPhase("idle");
        return;
      }
      console.warn("Live tracking unavailable, using record-then-check:", err?.message);
    }

    // 2) fallback: record, then check when the user presses Stop
    try {
      await recorder.start();
      setMode("classic");
      setPhase("recording");
      setInfoMsg("Live tracking is not available right now. Recite the verse, then press Stop and check.");
    } catch {
      setErrorMsg(MIC_BLOCKED);
      setPhase("idle");
    }
  };

  const handleStopReciting = async () => {
    setPhase("analyzing");

    if (mode === "live") {
      const final = await live.stop();
      if (final?.result) {
        setResult(final.result);
      } else if (!final) {
        setErrorMsg(
          "The connection was lost before the final check finished. The live marks are shown, but the full check did not run."
        );
      } else {
        setErrorMsg("The recording was too short for a final check. Try again and recite the whole verse.");
      }
      setPhase("done");
      return;
    }

    const blob = await recorder.stop();
    if (!blob || blob.size < 2000) {
      setErrorMsg("The recording was too short. Press Start Reciting and recite the whole verse.");
      setPhase("idle");
      return;
    }
    try {
      const words = await buildWordsPayload();
      const data = await analyzeRecitation({ blob, surahId: chapter.id, verseKey: verse.verse_key, words });
      setResult(data);
      setPhase("done");
    } catch (err) {
      console.error("Tajweed analysis failed:", err?.response?.status, err?.response?.data);
      setErrorMsg(err?.response?.data?.message || "We could not analyze this recording. Please try again in a moment.");
      setPhase("idle");
    }
  };

  // The live connection dropped while recording
  useEffect(() => {
    if (mode === "live" && phase === "recording" && live.status === "idle") {
      setErrorMsg(live.error || "The live connection was lost. Please try again.");
      setPhase("idle");
    }
  }, [live.status, live.error, mode, phase]);

  /* ----------------------- practise one word ----------------------- */

  const startPractice = async (w) => {
    stopListening();
    setPractice({ position: w.position, phase: "recording" });
    try {
      await recorder.start();
    } catch {
      setPractice({ position: w.position, phase: "idle", error: MIC_BLOCKED });
    }
  };

  const stopPractice = async (w) => {
    setPractice((p) => ({ ...p, phase: "analyzing" }));
    const blob = await recorder.stop();
    if (!blob || blob.size < 1500) {
      setPractice({ position: w.position, phase: "idle", error: "Too short. Say the word, then press Stop." });
      return;
    }
    try {
      const data = await analyzeRecitation({
        blob,
        surahId: chapter.id,
        verseKey: verse.verse_key,
        // strict: no hint about the expected word, so a wrong sound is not "auto-corrected"
        words: [{ position: w.position, text: w.text, rules: w.rules, ref_ms: null }],
        strict: true,
      });
      setPractice({ position: w.position, phase: "done", result: data.words?.[0] || null });
    } catch (err) {
      setPractice({
        position: w.position,
        phase: "idle",
        error: err?.response?.data?.message || "We could not check that. Please try again.",
      });
    }
  };

  const playWordAudio = (w) => {
    if (!w.audio) return;
    new Audio(w.audio).play().catch(() => {});
  };

  /* --------------------- navigation / cleanup --------------------- */

  useEffect(() => {
    stopListening();
    recorder.cancel();
    live.cancel();
    setResult(null);
    setSelected(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setPractice(null);
    setPhase("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verseIdx]);

  useEffect(() => {
    return () => {
      stopListening();
      recorder.cancel();
      live.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------- render ---------------------------- */

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-32">
        <RiLoader4Line size={32} className="theme-accent animate-spin" />
        <p className="text-sm theme-muted">Preparing {chapter.name_simple}...</p>
      </div>
    );
  }

  if (loadError || !verse) {
    return (
      <div className="reading-column px-4 py-24 text-center">
        <p className="theme-text mb-4">{loadError || "No verses found for this surah."}</p>
        <button type="button" onClick={onClose} className="theme-button cursor-pointer">
          Close Tajweed
        </button>
      </div>
    );
  }

  const practiceRecording = practice?.phase === "recording" || practice?.phase === "analyzing";
  const isBusy = phase === "starting" || phase === "recording" || phase === "analyzing" || practiceRecording;

  const selectedWord = wordItems.find((w) => w.position === selected);
  const selectedState = selectedWord ? baseOf(selectedWord.position) : null;
  const selectedFinal = selected ? resultByPos[selected] : null;
  const selectedLive = selected ? live.words[selected] : null;
  const heard = selectedFinal?.heard ?? selectedLive?.heard ?? null;
  const issues = selectedFinal
    ? (selectedFinal.issues || []).map((i) => ({ message: i.message, group: i.group }))
    : selectedLive?.issue
    ? [{ message: selectedLive.issue, group: null }]
    : [];
  const activeItem = wordItems.find((w) => w.position === currentActive);
  const repeats = live.final?.tracker?.stats?.repeats || 0;

  return (
    <div className="px-4 sm:px-6 py-6 flex flex-col items-center">
      <div className="w-full max-w-5xl">
        {/* Title bar */}
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold theme-text">
              Surah {chapter.name_simple} - Tajweed Practice
            </h1>
            <p className="text-sm theme-muted mt-1">
              Press Start Reciting and read the verse. The yellow word follows you, and each word turns green, red or
              grey as you go.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="theme-button-outline !rounded-full text-xs sm:text-sm cursor-pointer shrink-0"
          >
            <RiCloseLine size={16} />
            <span>Close Tajweed</span>
          </button>
        </div>

        {/* Verse navigator */}
        <div className="theme-card theme-card-static flex items-center justify-between gap-3 px-4 py-3 mb-5">
          <button
            type="button"
            onClick={() => setVerseIdx((i) => Math.max(0, i - 1))}
            disabled={verseIdx === 0 || isBusy}
            className="theme-icon-button theme-icon-button-sm cursor-pointer"
            aria-label="Previous verse"
          >
            <RiArrowLeftSLine size={20} />
          </button>

          <label className="flex items-center gap-2 text-sm theme-text">
            <span className="theme-muted">Verse</span>
            <select
              value={verseIdx}
              disabled={isBusy}
              onChange={(e) => setVerseIdx(Number(e.target.value))}
              className="bg-theme-soft border border-theme rounded-lg px-3 py-1.5 text-sm font-bold cursor-pointer"
            >
              {verses.map((v, i) => (
                <option key={v.verse_key} value={i}>
                  {v.verse_number}
                </option>
              ))}
            </select>
            <span className="theme-muted">of {verses.length}</span>
          </label>

          <button
            type="button"
            onClick={() => setVerseIdx((i) => Math.min(verses.length - 1, i + 1))}
            disabled={verseIdx >= verses.length - 1 || isBusy}
            className="theme-icon-button theme-icon-button-sm cursor-pointer"
            aria-label="Next verse"
          >
            <RiArrowRightSLine size={20} />
          </button>
        </div>

        {/* Word-by-word */}
        <div className="theme-card theme-card-static p-5 sm:p-8">
          <div className="flex items-center justify-between mb-5 gap-3 flex-wrap">
            <label className="flex items-center gap-2 text-xs theme-muted cursor-pointer">
              <input type="checkbox" checked={showColors} onChange={(e) => setShowColors(e.target.checked)} />
              Show tajweed colors
            </label>
            {result && <span className="theme-badge">Score {result.score}%</span>}
          </div>

          <div dir="rtl" lang="ar" className="flex flex-wrap justify-center gap-3 tj">
            {wordItems.map((w) => {
              const base = baseOf(w.position);
              const state = currentActive === w.position ? "active" : base;
              const isRuleHit = highlightClasses.length > 0 && w.rules.some((c) => highlightClasses.includes(c));
              return (
                <button
                  key={w.position}
                  id={`tj-word-${w.position}`}
                  type="button"
                  onClick={() => setSelected(w.position)}
                  title={STATE_LABEL[state]}
                  className={`flex flex-col items-center gap-1 rounded-2xl border px-4 py-3 min-w-[4.5rem] transition-all duration-300 cursor-pointer ${STATE_STYLE[state]} ${
                    isRuleHit ? "outline outline-2 outline-sky-400" : ""
                  } ${selected === w.position ? "!border-accent" : ""}`}
                >
                  {showColors && w.html ? (
                    <span
                      className="font-quran text-3xl sm:text-4xl leading-[1.7]"
                      dangerouslySetInnerHTML={{ __html: w.html }}
                    />
                  ) : (
                    <span className="font-quran text-3xl sm:text-4xl leading-[1.7] theme-text">{w.text}</span>
                  )}
                  <span dir="ltr" className="text-[11px] theme-subtle">
                    {w.transliteration}
                  </span>
                  <span className="sr-only">{STATE_LABEL[state]}</span>
                </button>
              );
            })}
          </div>

          {/* State legend */}
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-5 text-xs theme-muted">
            {STATE_LEGEND.map((s) => (
              <span key={s.id} className="flex items-center gap-1.5">
                <span className={`inline-block h-2.5 w-2.5 rounded-full ${s.dot}`} />
                {s.label}
              </span>
            ))}
          </div>

          {/* Live notice: repeat, jump, pause, quiet microphone ... */}
          {live.notice && (
            <p
              role="status"
              aria-live="polite"
              className={`mt-5 rounded-xl border px-4 py-2 text-sm theme-text ${
                NOTICE_STYLE[live.notice.type] || NOTICE_STYLE.info
              }`}
            >
              {live.notice.message}
            </p>
          )}

          {/* Live progress */}
          {showStats && (
            <div className="mt-5 rounded-xl border border-theme p-4" aria-label="Recitation progress">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
                <Stat label="Words" value={wordItems.length} />
                <Stat label="Correct" value={stats.correct} tone="text-emerald-600" />
                <Stat label="Incorrect" value={stats.error} tone="text-red-500" />
                <Stat label="Skipped" value={stats.skipped} tone="text-gray-500" />
                <Stat
                  label="Current word"
                  value={activeItem ? `${activeItem.position}/${wordItems.length}` : "-"}
                  hint={activeItem?.transliteration}
                />
                <Stat label="Accuracy" value={stats.accuracy == null ? "-" : `${stats.accuracy}%`} />
              </div>
              {stats.uncertain > 0 && (
                <p className="text-xs theme-muted mt-3 text-center">
                  {stats.uncertain} word{stats.uncertain > 1 ? "s were" : " was"} unclear and not counted as mistakes.
                </p>
              )}
              {phase === "recording" && mode === "live" && (
                <div className="mt-4">
                  <div className="h-2 rounded-full bg-theme-soft overflow-hidden" aria-hidden="true">
                    <div
                      className="h-full bg-emerald-500 transition-[width] duration-100"
                      style={{ width: `${Math.round(live.level * 100)}%` }}
                    />
                  </div>
                  <p className="text-xs theme-muted mt-1 text-center">
                    {live.speaking ? "Listening to you..." : "Waiting for you to recite..."}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Word feedback */}
          {selectedWord && (
            <section className="mt-5 rounded-xl border border-theme bg-theme-soft p-4 text-sm theme-text" aria-label="Word feedback">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p dir="rtl" lang="ar" className="font-quran text-4xl leading-[1.7]">
                    {selectedWord.text}
                  </p>
                  {selectedWord.translation && <p className="theme-muted">{selectedWord.translation}</p>}
                </div>
                <span className="theme-badge">{STATE_LABEL[selectedState]}</span>
              </div>

              <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <div>
                  <dt className="font-semibold">Expected pronunciation</dt>
                  <dd className="theme-muted">{selectedWord.transliteration || "Not available"}</dd>
                </div>
                <div>
                  <dt className="font-semibold">What we heard</dt>
                  <dd className="theme-muted">
                    {heard ? (
                      <span dir="rtl" lang="ar" className="font-quran text-xl">
                        {heard}
                      </span>
                    ) : (
                      "Not available for this word"
                    )}
                  </dd>
                </div>
              </dl>

              <p className="mt-3 theme-muted">{STATE_EXPLAIN[selectedState]}</p>

              {issues.map((issue, i) => (
                <div key={i} className="mt-2 flex flex-wrap items-start gap-x-3 gap-y-1">
                  <p className="text-amber-600">
                    {issue.message}
                    {CHECK_TAG[issue.group] && <span className="theme-badge ms-2">{CHECK_TAG[issue.group]}</span>}
                  </p>
                  {GUIDE[issue.group] && (
                    <button
                      type="button"
                      onClick={() => openGuide(issue.group)}
                      className="theme-button-outline !min-h-[1.75rem] !px-3 !rounded-full text-xs cursor-pointer"
                    >
                      How to fix
                    </button>
                  )}
                </div>
              ))}

              {selectedWord.rules.length > 0 && (
                <div className="mt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Tajweed rules in this word:</span>
                    {[...new Set(selectedWord.rules)].map((cls) => (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => openGuide(groupOfClass(cls))}
                        className="theme-badge cursor-pointer hover:border-accent"
                      >
                        {labelOfClass(cls)}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs theme-subtle mt-1">
                    Shown for learning. Only madd and ghunnah length, qalqalah echo and some letter mix-ups are
                    checked, and those checks are estimates.
                  </p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => playWordAudio(selectedWord)}
                  disabled={!selectedWord.audio || phase === "recording"}
                  className="theme-button-outline !min-h-[2.25rem] !px-4 !rounded-full text-xs cursor-pointer disabled:opacity-50"
                >
                  <RiHeadphoneLine size={16} />
                  <span>Hear correct</span>
                </button>

                {practice?.position === selectedWord.position && practice.phase === "recording" ? (
                  <button
                    type="button"
                    onClick={() => stopPractice(selectedWord)}
                    className="theme-button-outline !min-h-[2.25rem] !px-4 !rounded-full text-xs cursor-pointer !border-red-500 !text-red-500"
                  >
                    <RiStopCircleLine size={16} />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => startPractice(selectedWord)}
                    disabled={isBusy}
                    className="theme-button-outline !min-h-[2.25rem] !px-4 !rounded-full text-xs cursor-pointer disabled:opacity-50"
                  >
                    {practice?.position === selectedWord.position && practice.phase === "analyzing" ? (
                      <RiLoader4Line size={16} className="animate-spin" />
                    ) : (
                      <RiMicLine size={16} />
                    )}
                    <span>
                      {practice?.position === selectedWord.position && practice.phase === "analyzing"
                        ? "Checking..."
                        : practice?.position === selectedWord.position && practice.phase === "done"
                        ? "Practise again"
                        : "Practise this word"}
                    </span>
                  </button>
                )}
              </div>

              {practice?.position === selectedWord.position && (
                <div className="mt-3 rounded-lg border border-theme p-3">
                  {practice.phase === "recording" && (
                    <p className="text-red-500 animate-pulse">Recording... say only this word, then press Stop.</p>
                  )}
                  {practice.error && <p className="text-red-500">{practice.error}</p>}
                  {practice.phase === "done" && (
                    <>
                      <p className="font-semibold">
                        {practice.result
                          ? STATE_LABEL[stateFromResult(practice.result)]
                          : "We could not hear a clear word."}
                      </p>
                      {practice.result?.heard && (
                        <p className="theme-muted">
                          We heard:{" "}
                          <span dir="rtl" lang="ar" className="font-quran text-xl">
                            {practice.result.heard}
                          </span>
                        </p>
                      )}
                      {(practice.result?.issues || []).map((issue, i) => (
                        <p key={i} className="text-amber-600 mt-1">
                          {issue.message}
                        </p>
                      ))}
                      {practice.result && stateFromResult(practice.result) === "correct" && (
                        <p className="text-emerald-600 mt-1">Well done. That sounded right.</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Result summary */}
          {result && (
            <div className="mt-5 rounded-xl border border-theme p-4 text-sm theme-text">
              <p className="font-bold mb-1">Your recitation</p>
              <p className="theme-muted">{result.summary}</p>
              {repeats > 0 && (
                <p className="theme-muted mt-1">
                  You repeated part of the verse {repeats} time{repeats > 1 ? "s" : ""}.
                </p>
              )}
              {result.experimental?.length > 0 && (
                <p className="text-xs theme-subtle mt-2">
                  Experimental checks: {result.experimental.join(" and ")}. They use simple sound analysis, so
                  treat them as hints and confirm with a teacher.
                </p>
              )}
            </div>
          )}

          {infoMsg && <p className="mt-5 text-sm text-sky-600">{infoMsg}</p>}
          {errorMsg && <p className="mt-5 text-sm text-red-500">{errorMsg}</p>}
        </div>

        {/* Action buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
          <button
            type="button"
            onClick={handleListen}
            disabled={isBusy}
            className="theme-button !min-h-[3.5rem] !rounded-2xl text-base cursor-pointer justify-center"
          >
            {isListening ? <RiStopCircleLine size={22} /> : <RiHeadphoneLine size={22} />}
            <span>{isListening ? "Stop listening" : "Listen to Correct"}</span>
          </button>

          {phase === "recording" ? (
            <button
              type="button"
              onClick={handleStopReciting}
              className="theme-button-outline !min-h-[3.5rem] !rounded-2xl text-base cursor-pointer justify-center !border-red-500 !text-red-500"
            >
              <RiStopCircleLine size={22} />
              <span>{mode === "live" ? "Stop" : "Stop and check"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartReciting}
              disabled={phase === "starting" || phase === "analyzing" || isListening || practiceRecording}
              className="theme-button-outline !min-h-[3.5rem] !rounded-2xl text-base cursor-pointer justify-center"
            >
              {phase === "analyzing" || phase === "starting" ? (
                <RiLoader4Line size={22} className="animate-spin" />
              ) : (
                <RiMicLine size={22} />
              )}
              <span>
                {phase === "starting"
                  ? "Starting..."
                  : phase === "analyzing"
                  ? "Final check..."
                  : phase === "done"
                  ? "Recite again"
                  : "Start Reciting"}
              </span>
            </button>
          )}
        </div>

        {phase === "recording" && mode === "classic" && (
          <p className="text-center text-sm text-red-500 mt-3 animate-pulse">
            Recording... recite verse {verse.verse_number}, then press Stop and check.
          </p>
        )}

        {/* Rule legend: tap a rule to learn how to pronounce it */}
        <p className="text-center text-xs theme-subtle mt-8 mb-2">Tap a rule to learn how to pronounce it</p>
        <div className="flex flex-wrap justify-center gap-2 text-xs">
          {LEGEND_GROUPS.map((item) => {
            const active = guideGroup === item.id;
            const count = groupCounts[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setGuideGroup(active ? null : item.id)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-semibold cursor-pointer transition ${
                  active ? "border-accent bg-theme-soft theme-text" : "border-theme theme-muted hover:theme-text"
                }`}
              >
                <span className={`tj-dot ${item.dot}`} />
                {item.label}
                {count > 0 && <span className="theme-badge !px-1.5 !py-0">{count}</span>}
              </button>
            );
          })}
        </div>

        <div ref={guideRef}>
          {guideGroup && (
            <RuleGuide
              groupId={guideGroup}
              wordCount={groupCounts[guideGroup] || 0}
              highlighted={highlightGroup === guideGroup}
              onToggleHighlight={() => setHighlightGroup((g) => (g === guideGroup ? null : guideGroup))}
              onClose={() => {
                setGuideGroup(null);
                setHighlightGroup(null);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

const Stat = ({ label, value, tone = "theme-text", hint }) => (
  <div>
    <p className={`text-xl font-extrabold ${tone}`}>{value}</p>
    <p className="text-xs theme-muted">{label}</p>
    {hint && <p dir="ltr" className="text-[11px] theme-subtle">{hint}</p>}
  </div>
);

export default TajweedMode;