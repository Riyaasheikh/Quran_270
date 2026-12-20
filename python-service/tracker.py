"""
RecitationTracker: follows a reciter through a verse, word by word.

It receives batches of CONFIRMED heard words (from the live session) and keeps:
  - pos      : index of the next expected word
  - states   : per expected word -> correct | uncertain | error | skipped
  - events   : repeat / jump / pause / unclear messages for the UI

Design rules (from the feature brief):
  * Never call something an error when the evidence is weak. Low speech-recognition
    confidence gives "uncertain" (or nothing), not "error".
  * Detect repeats (going back), jumps (going ahead) and pauses.
  * Word recognition only. It does not claim to verify tajweed rules.
"""
from __future__ import annotations

from collections import Counter

from core import align, makhraj_hints, normalize, similarity

CORRECT_AT = 0.85      # similarity at or above this = recognized as the expected word
UNCERTAIN_AT = 0.70    # between this and CORRECT_AT = probably right, but not sure
WEAK = 0.55            # below this a pairing is not treated as an anchor
LOW_CONF = 0.45        # speech-recognition confidence below this never produces "error"
NOISE_CONF = 0.60      # an unmatched word needs at least this confidence to count at all
LOOKAHEAD = 4          # how many words ahead we accept without calling it a jump
BACK_WINDOW = 12       # how far back we look for a repeat
PAUSE_S = 2.0          # gap between words that counts as a pause


class RecitationTracker:
    def __init__(self, expected: list[dict]):
        self.expected = expected
        self.exp_norm = [normalize(w["text"]) for w in expected]
        # Disconnected letters (طسٓ, الٓمٓ, يسٓ ...) carry a maddah mark. Speech models spell
        # them out in many different ways, so they can be "uncertain" but never an "error".
        self.is_letters = [
            "\u0653" in w["text"] and len(normalize(w["text"])) <= 5 for w in expected
        ]
        self.n = len(expected)
        self.pos = 0
        self.states: dict[int, dict] = {}
        self.events: list[dict] = []
        self.last_end: float | None = None
        self.repeats = 0
        self.jumps = 0

    # ------------------------------------------------------------------ helpers
    def _event(self, kind: str, message: str, **extra):
        self.events.append({"type": kind, "message": message, **extra})

    def _set(self, idx: int, status: str, heard=None, sim=None, conf=None, issue=None):
        self.states[idx] = {
            "status": status,
            "heard": heard,
            "similarity": None if sim is None else round(float(sim), 2),
            "confidence": None if conf is None else round(float(conf), 2),
            "issue": issue,
        }

    def prompt_text(self) -> str:
        """Expected words around the current position, used to guide the speech model."""
        lo, hi = max(0, self.pos - 2), min(self.n, self.pos + 8)
        return " ".join(self.exp_norm[lo:hi])

    # ------------------------------------------------------------------ grading
    def _grade(self, idx: int, heard: dict, sim: float):
        conf = float(heard.get("prob", 1.0))
        if sim >= CORRECT_AT:
            status = "correct"
        elif conf < LOW_CONF:
            status = "uncertain"   # the recognizer itself was unsure: do not blame the reader
        elif sim >= UNCERTAIN_AT:
            status = "uncertain"
        else:
            status = "error"

        if status == "error" and self.is_letters[idx]:
            status = "uncertain"

        issue = None
        if status != "correct":
            issue = f"We heard “{heard['text']}”."
            if self.is_letters[idx]:
                issue += " Disconnected letters are hard to recognize automatically, so this is only a hint."
            hints = makhraj_hints(self.exp_norm[idx], heard["norm"])
            if hints:
                exp_letter, heard_letter, tip = hints[0]
                issue += f" Possible letter mix-up: {heard_letter} instead of {exp_letter}. {tip} (experimental)"
        self._set(idx, status, heard=heard["text"], sim=sim, conf=conf, issue=issue)

    # ------------------------------------------------------------------ repeat / jump
    def _match_score(self, k: int, words: list[dict]) -> float | None:
        """How well words[0:] match the expected words starting at k (None = not a match)."""
        first = similarity(self.exp_norm[k], words[0]["norm"])
        if first < 0.9:
            return None
        if len(words) > 1 and k + 1 < self.n:
            second = similarity(self.exp_norm[k + 1], words[1]["norm"])
            if second < 0.8:
                return None
            return (first + second) / 2
        # a single word only counts when it is long enough to be distinctive
        return first if len(words[0]["norm"]) >= 4 else None

    def _reposition(self, words: list[dict]) -> None:
        if self.pos >= self.n:
            return
        first = words[0]["norm"]
        near_end = min(self.n, self.pos + LOOKAHEAD + 1)
        if any(similarity(self.exp_norm[j], first) >= CORRECT_AT for j in range(self.pos, near_end)):
            return  # normal forward reading

        # repeat: the reader went back
        best_k, best = None, 0.0
        for k in range(max(0, self.pos - BACK_WINDOW), self.pos):
            score = self._match_score(k, words)
            if score is not None and score >= best:
                best_k, best = k, score
        if best_k is not None:
            self.repeats += 1
            self._event("repeat", f"You went back to word {best_k + 1}.", index=best_k)
            self.pos = best_k
            return

        # jump: the reader skipped far ahead
        for j in range(near_end, self.n):
            if self._match_score(j, words) is not None:
                for g in range(self.pos, j):
                    self._set(g, "skipped")
                self.jumps += 1
                self._event("jump", f"You jumped ahead to word {j + 1}.", index=j)
                self.pos = j
                return

    # ------------------------------------------------------------------ main entry
    def commit(self, words: list[dict]) -> None:
        """Apply a batch of confirmed heard words (dicts with text, norm, start, end, prob)."""
        if not words or self.pos >= self.n:
            return

        if self.last_end is not None:
            gap = words[0]["start"] - self.last_end
            if gap >= PAUSE_S:
                self._event("pause", f"You paused for about {gap:.0f} seconds.", index=self.pos)

        self._reposition(words)
        self._apply(words)
        self.last_end = words[-1]["end"]

    def _apply(self, words: list[dict]) -> None:
        window = self.exp_norm[self.pos: self.pos + len(words) + LOOKAHEAD]
        if not window:
            return
        pairs = align(window, words)
        scored = [(i, h, similarity(window[i], h["norm"])) for i, h in sorted(pairs.items())]
        anchors = [t for t in scored if t[2] >= WEAK]

        if not anchors:
            self._unmatched(words)
            return

        base = self.pos
        first_i = scored[0][0]
        # skipped words before the first pairing (only when that pairing is confident)
        if first_i > 0 and scored[0][2] >= CORRECT_AT:
            for g in range(base, base + first_i):
                self._set(g, "skipped")
            self._event("skip", f"{first_i} word(s) were skipped.", index=base)
        last_i = None
        for i, h, sim in scored:
            if last_i is not None and i - last_i > 1:
                for g in range(base + last_i + 1, base + i):
                    self._set(g, "skipped")
            self._grade(base + i, h, sim)
            last_i = i
        self.pos = base + last_i + 1

        # a heard word that was not used and equals a recent expected word = repeated word
        used = set()
        for _, h, _ in scored:
            used.add(id(h))
            for part in h.get("_parts", []):
                used.add(id(part))
        recent = [self.exp_norm[g] for g in range(max(0, base - 1), self.pos)]
        for w in words:
            if id(w) not in used and any(similarity(r, w["norm"]) >= 0.9 for r in recent):
                self._event("repeat_word", f"You repeated “{w['text']}”.", index=min(self.pos, self.n - 1))
                self.repeats += 1
                break

    def _unmatched(self, words: list[dict]) -> None:
        """Words that match nothing nearby: a substitution, or just noise."""
        confident = [w for w in words if float(w.get("prob", 1.0)) >= NOISE_CONF and len(w["norm"]) >= 2]
        if not confident:
            self._event("unclear", "We could not make out the last words clearly.")
            return
        for w in confident[:LOOKAHEAD]:
            if self.pos >= self.n:
                break
            sim = similarity(self.exp_norm[self.pos], w["norm"])
            self._set(
                self.pos, "error", heard=w["text"], sim=sim, conf=w.get("prob", 1.0),
                issue=f"We heard “{w['text']}” instead of this word.",
            )
            self.pos += 1

    # ------------------------------------------------------------------ live preview
    def active_index(self, tail: list[dict]) -> int | None:
        """Index of the word being spoken now, from the not-yet-confirmed tail."""
        if self.n == 0:
            return None
        if not tail:
            return self.pos if self.pos < self.n else None
        window = self.exp_norm[self.pos: self.pos + len(tail) + LOOKAHEAD]
        if not window:
            return None
        pairs = align(window, tail)
        hits = [i for i, h in pairs.items() if similarity(window[i], h["norm"]) >= WEAK]
        if not hits:
            return self.pos if self.pos < self.n else None
        return min(self.pos + max(hits), self.n - 1)

    # ------------------------------------------------------------------ results
    def finish(self) -> None:
        """The reader stopped: everything not reached counts as not recited."""
        for g in range(self.pos, self.n):
            if g not in self.states:
                self._set(g, "skipped")

    def stats(self) -> dict:
        counts = Counter(s["status"] for s in self.states.values())
        graded = sum(counts.values())
        return {
            "total": self.n,
            "correct": counts["correct"],
            "incorrect": counts["error"],
            "uncertain": counts["uncertain"],
            "skipped": counts["skipped"],
            "reached": min(self.pos, self.n),
            "accuracy": None if graded == 0 else round(100 * counts["correct"] / graded),
            "repeats": self.repeats,
        }

    def snapshot(self, active: int | None) -> dict:
        events, self.events = self.events, []
        return {
            "words": {self.expected[i]["position"]: s for i, s in self.states.items()},
            "active": None if active is None else self.expected[active]["position"],
            "stats": self.stats(),
            "events": events,
        }