"""
LiveSession: turns a stream of microphone audio into confirmed words for the tracker.

How it stays "live" with a model that is not a streaming model:
  * Every ~0.7 s of new audio, the recent window (since the last confirmed word, at most
    10 s) is decoded again.
  * A word is only CONFIRMED when two decodes in a row agree on it (the "local agreement"
    rule). Unconfirmed words are shown only as the yellow "you are here" marker.
  * Silence is never sent to the model (energy gate), which prevents the model from
    inventing words, and a pause of more than ~1.2 s confirms what was heard so far.
"""
from __future__ import annotations

import numpy as np

from core import similarity
from tracker import RecitationTracker

SR = 16000
MIN_NEW_S = 0.7          # decode again after this much new audio
MAX_WINDOW_S = 10.0      # never decode more than this much at once (keeps latency flat)
SPEECH_DB = -45.0        # quieter than this (dBFS) counts as silence
SILENT_TAIL_S = 1.2      # this much silence at the end confirms the pending words
QUIET_MIC_DB = -52.0     # if the whole recording stays below this, warn about the microphone
MAX_AUDIO_S = 600        # hard limit: 10 minutes per session
AGREE_AT = 0.9           # two decodes "agree" on a word when their similarity is at least this


def rms_db(x: np.ndarray) -> float:
    if x.size == 0:
        return -120.0
    return float(20 * np.log10(np.sqrt(np.mean(np.square(x))) + 1e-9))


class LiveSession:
    def __init__(self, expected: list[dict], transcribe_fn, use_prompt: bool = True):
        """transcribe_fn(clip: float32 ndarray, prompt: str | None) -> [{text, norm, start, end, prob}] (relative times)."""
        self.tracker = RecitationTracker(expected)
        self._transcribe = transcribe_fn
        self.use_prompt = use_prompt

        self._buf = bytearray()          # int16 little-endian PCM at 16 kHz
        self._last_decode_at = 0.0
        self.window_start = 0.0
        self.committed_end = 0.0
        self.prev_hyp: list[dict] = []
        self.active: int | None = 0 if expected else None
        self._warned_quiet = False

    # ------------------------------------------------------------------ audio in
    @property
    def duration(self) -> float:
        return len(self._buf) / 2 / SR

    def too_long(self) -> bool:
        return self.duration >= MAX_AUDIO_S

    def add_pcm16(self, data: bytes) -> None:
        if len(data) % 2:
            data = data[:-1]
        self._buf.extend(data)

    def _slice(self, t0: float, t1: float) -> np.ndarray:
        a = max(0, int(t0 * SR)) * 2
        b = max(a, int(t1 * SR) * 2)
        raw = np.frombuffer(bytes(self._buf[a:b]), dtype="<i2")
        return raw.astype(np.float32) / 32768.0

    def full_audio(self) -> np.ndarray:
        return self._slice(0.0, self.duration)

    def ready(self) -> bool:
        return self.duration - self._last_decode_at >= MIN_NEW_S

    # ------------------------------------------------------------------ one live step
    def step(self) -> dict:
        t_now = self.duration
        self._last_decode_at = t_now
        start = max(self.window_start, t_now - MAX_WINDOW_S)
        clip = self._slice(start, t_now)
        extra_events: list[dict] = []

        # whole-recording check: is the microphone simply too quiet?
        if t_now >= 4.0 and not self._warned_quiet:
            if rms_db(self._slice(max(0.0, t_now - 4.0), t_now)) < QUIET_MIC_DB:
                self._warned_quiet = True
                extra_events.append({
                    "type": "quiet",
                    "message": "We can barely hear you. Move closer to the microphone or raise the input volume.",
                })

        speech_in_window = rms_db(clip) >= SPEECH_DB
        tail_silent = rms_db(self._slice(max(start, t_now - SILENT_TAIL_S), t_now)) < SPEECH_DB

        hyp: list[dict] = []
        if speech_in_window:
            prompt = self.tracker.prompt_text() if self.use_prompt else None
            for w in self._transcribe(clip, prompt):
                ws, we = w["start"] + start, w["end"] + start
                if we <= self.committed_end + 0.02:
                    continue  # already confirmed earlier
                hyp.append({**w, "start": ws, "end": we})

        # local agreement: confirm the leading words that two decodes in a row agree on
        n = 0
        limit = min(len(hyp), len(self.prev_hyp))
        while n < limit and similarity(hyp[n]["norm"], self.prev_hyp[n]["norm"]) >= AGREE_AT:
            n += 1
        if hyp and tail_silent and t_now - start >= SILENT_TAIL_S:
            n = len(hyp)  # the reader paused: confirm everything heard so far

        confirmed = hyp[:n]
        if confirmed:
            self.tracker.commit(confirmed)
            self.committed_end = confirmed[-1]["end"]
            self.window_start = max(0.0, self.committed_end - 0.1)
        self.prev_hyp = hyp[n:]

        self.active = self.tracker.active_index(self.prev_hyp)
        snap = self.tracker.snapshot(self.active)
        snap["events"].extend(extra_events)
        snap["speaking"] = speech_in_window and not tail_silent
        snap["duration"] = round(t_now, 1)
        return snap