"""
Shared, model-free helpers: Arabic normalization, word alignment, makhraj hints,
the qalqalah release detector and audio decoding. Kept separate from main.py so the
live tracker and the tests can use them without loading Whisper.
"""
import difflib
import re

import av
import numpy as np

DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")

CORRECT_AT = 0.85
CHECK_AT = 0.50
TOO_SHORT = 0.70
TOO_LONG = 1.60


def normalize(text: str) -> str:
    """Strip diacritics and unify letter variants so Uthmani text matches Whisper output."""
    text = DIACRITICS.sub("", text)
    text = re.sub("[أإآٱ]", "ا", text)
    text = text.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي").replace("ء", "")
    return re.sub(r"[^\u0621-\u064A]", "", text)


def duration_rule(rules: list[str]) -> str | None:
    for r in rules:
        if r.startswith("madda"):
            return "Madd"
        if r in ("ghunnah", "idgham_ghunnah"):
            return "Ghunnah"
    return None


def load_audio(path: str, sample_rate: int = 16000) -> np.ndarray:
    """
    Decode any audio file (webm/opus, mp3, wav, m4a) to 16 kHz mono float32.
    This replaces faster-whisper's own decoder, which fails on some PyAV versions
    ("open() got an unexpected keyword argument 'metadata_errors'").
    """
    container = av.open(path)
    try:
        stream = next(s for s in container.streams if s.type == "audio")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=sample_rate)
        chunks = []

        def collect(frames):
            if frames is None:
                return
            if not isinstance(frames, list):  # older PyAV returns a single frame
                frames = [frames]
            for f in frames:
                chunks.append(f.to_ndarray().reshape(-1))

        for frame in container.decode(stream):
            collect(resampler.resample(frame))
        collect(resampler.resample(None))  # flush
    finally:
        container.close()

    if not chunks:
        raise ValueError("no audio found in the recording")
    return np.concatenate(chunks).astype(np.float32) / 32768.0


# ---------------------------------------------------------------------------
# Makhraj hints (letter confusions) - based on what Whisper heard
# ---------------------------------------------------------------------------
# (expected letter, heard letter) -> how to fix it
MAKHRAJ_TIPS = {
    ("ص", "س"): "Saad is a heavy letter: raise the back of your tongue toward the roof of your mouth. Seen is light and thin.",
    ("س", "ص"): "Seen is light and thin. Keep the back of your tongue low, so it does not turn heavy like Saad.",
    ("ض", "د"): "Daad comes from the side of the tongue pressed against the upper molars, and it is heavy. Dal uses the tongue tip and is light.",
    ("د", "ض"): "Dal uses the tip of the tongue at the base of the upper front teeth and is light, not heavy like Daad.",
    ("ط", "ت"): "Taa (ط) is heavy with a strong release: raise the back of the tongue. Ta (ت) is light and thin.",
    ("ت", "ط"): "Ta (ت) is light and thin. Keep the back of your tongue low so it does not turn heavy like ط.",
    ("ظ", "ز"): "Dhaa (ظ) puts the tongue tip against the tips of the upper front teeth and is heavy. Zay (ز) stays behind the teeth.",
    ("ز", "ظ"): "Zay (ز) keeps the tongue behind the teeth, light, with a buzzing sound, not heavy like ظ.",
    ("ث", "س"): "Thaa (ث) needs the tongue tip lightly touching the tips of the upper front teeth, with airflow. Seen keeps the tongue behind the teeth.",
    ("ذ", "ز"): "Dhal (ذ) uses the same tongue position as Thaa, with the voice on. Zay keeps the tongue behind the teeth.",
    ("ق", "ك"): "Qaf (ق) comes from the very back of the tongue and is heavy. Kaf (ك) comes further forward and is light.",
    ("ك", "ق"): "Kaf (ك) comes from further forward in the mouth and is light, not deep and heavy like Qaf.",
    ("ح", "ه"): "Haa (ح) comes from the middle of the throat, breathy and whispered, with some friction. Haa (ه) comes from the deepest part of the throat.",
    ("ه", "ح"): "Haa (ه) comes from the deepest part of the throat, a soft breath. Do not add the friction of ح.",
    ("ع", "ا"): "Ayn (ع) comes from the middle of the throat with a gentle squeeze. Do not turn it into a plain alif or hamza.",
    ("خ", "ه"): "Khaa (خ) comes from the top of the throat with friction, like a light gargle. Haa (ه) is only a soft breath.",
}


def makhraj_hints(exp: str, heard: str) -> list[tuple[str, str, str]]:
    """Compare two normalized words letter by letter and report known confusable swaps."""
    hints = []
    matcher = difflib.SequenceMatcher(a=exp, b=heard, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "replace" and (i2 - i1) == (j2 - j1):
            for k in range(i2 - i1):
                tip = MAKHRAJ_TIPS.get((exp[i1 + k], heard[j1 + k]))
                if tip:
                    hints.append((exp[i1 + k], heard[j1 + k], tip))
    return hints


# ---------------------------------------------------------------------------
# Qalqalah: look for a plosive release burst right after voiced sound
# ---------------------------------------------------------------------------
def has_release_burst(audio: np.ndarray, sr: int, t0: float, t1: float, pad: float = 0.12):
    """
    Qalqalah is a small "bounce": the sound closes, then releases with a short burst.
    A release looks like a sudden, strong jump of high-frequency energy right after voiced
    sound. A steady vowel, or a vowel fading into room noise, does not do that.
    Returns True/False, or None if the window is too short.
    Experimental: it detects that a release happened, not how well it was pronounced.
    """
    a = audio[int(max(0.0, t0 - pad) * sr): int((t1 + pad) * sr)]
    frame, hop = int(0.010 * sr), int(0.005 * sr)
    if len(a) < frame * 8:
        return None
    n = (len(a) - frame) // hop
    window = np.hanning(frame)
    freqs = np.fft.rfftfreq(frame, 1.0 / sr)
    hi_mask, lo_mask = freqs >= 1500, freqs <= 800

    hi, lo, ratio = [], [], []
    for i in range(n):
        spec = np.abs(np.fft.rfft(a[i * hop: i * hop + frame] * window)) ** 2
        h, l = spec[hi_mask].sum() + 1e-12, spec[lo_mask].sum() + 1e-12
        hi.append(10 * np.log10(h))
        lo.append(10 * np.log10(l))
        ratio.append(10 * np.log10(h / l))
    hi, lo, ratio = np.array(hi), np.array(lo), np.array(ratio)
    lo = np.maximum(lo, lo.max() - 60)
    noise_floor = np.percentile(hi, 10)

    for i in range(3, n):
        # real HF energy (not just a vowel fading into room noise), strongly HF-weighted
        burst = (
            hi[i] - hi[i - 3] >= 9
            and hi[i] >= noise_floor + 20
            and ratio[i] >= -20
        )
        voiced_before = lo[max(0, i - 12): max(1, i - 2)].max() >= lo.max() - 20
        if burst and voiced_before:
            return True
    return False


def similarity(a: str, b: str) -> float:
    """
    Word similarity 0..1. Alef is ignored on both sides: the Uthmani text writes many long
    "aa" sounds with a small dagger alef that speech models usually spell with a full alef
    (or leave out), and that spelling difference says nothing about pronunciation.
    """
    a, b = a.replace("ا", ""), b.replace("ا", "")
    return difflib.SequenceMatcher(a=a, b=b).ratio()


def align(exp_norm: list[str], heard: list[dict]) -> dict[int, dict]:
    """
    Dynamic-programming alignment of expected words to heard words.
    Handles: skipped words, extra words, and one expected word that Whisper split
    into two (for example the letters Ta-Seen, heard as "taa" + "seen").
    Returns {expected_index: heard_word_dict}.
    """
    n, m = len(exp_norm), len(heard)
    MATCH_BIAS, SKIP_EXP, SKIP_HEARD, MERGE_COST = 0.45, -0.30, -0.20, 0.05

    dp = [[0.0] * (m + 1) for _ in range(n + 1)]
    back = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0], back[i][0] = i * SKIP_EXP, "skip_exp"
    for j in range(1, m + 1):
        dp[0][j], back[0][j] = j * SKIP_HEARD, "skip_heard"

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            best, move = dp[i - 1][j] + SKIP_EXP, "skip_exp"
            v = dp[i][j - 1] + SKIP_HEARD
            if v > best:
                best, move = v, "skip_heard"
            v = dp[i - 1][j - 1] + similarity(exp_norm[i - 1], heard[j - 1]["norm"]) - MATCH_BIAS
            if v > best:
                best, move = v, "pair"
            if j >= 2:
                merged = heard[j - 2]["norm"] + heard[j - 1]["norm"]
                v = dp[i - 1][j - 2] + similarity(exp_norm[i - 1], merged) - MATCH_BIAS - MERGE_COST
                if v > best:
                    best, move = v, "merge"
            dp[i][j], back[i][j] = best, move

    pairs: dict[int, dict] = {}
    i, j = n, m
    while i > 0 or j > 0:
        move = back[i][j]
        if move == "skip_exp":
            i -= 1
        elif move == "skip_heard":
            j -= 1
        elif move == "pair":
            pairs[i - 1] = heard[j - 1]
            i, j = i - 1, j - 1
        else:  # merge
            a, b = heard[j - 2], heard[j - 1]
            pairs[i - 1] = {
                "text": f"{a['text']} {b['text']}",
                "norm": a["norm"] + b["norm"],
                "start": a["start"],
                "end": b["end"],
                "prob": min(a.get("prob", 1.0), b.get("prob", 1.0)),
                "_parts": [a, b],
            }
            i, j = i - 1, j - 2
    return pairs