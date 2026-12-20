"""
Tajweed service.

  POST /analyze      record-then-check: one finished recording -> full result
  WS   /ws/recite    live: microphone audio streams in, word states stream out

Both use the same word matching and the same final analysis (madd / ghunnah length,
qalqalah and makhraj hints). The live path adds a tracker that follows the reader through
the verse. Word recognition is separate from tajweed assessment: tajweed items that cannot
be verified reliably are marked experimental and never presented as confirmed.
"""
import asyncio
import json
import os
import statistics
import tempfile
import threading
import traceback

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket
from faster_whisper import WhisperModel

from core import (
    CHECK_AT,
    CORRECT_AT,
    TOO_LONG,
    TOO_SHORT,
    align,
    duration_rule,
    has_release_burst,
    load_audio,
    makhraj_hints,
    normalize,
    similarity,
)
from live import SR, LiveSession
from security import ALLOWED_ORIGINS, SECRET, origin_allowed, verify_token

MODEL_NAME = os.getenv("WHISPER_MODEL", "small")  # or a path to a Quran-tuned CTranslate2 model
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")        # "cuda" if you have a GPU
COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")     # "float16" on GPU
# The prompt helps Whisper keep short words, but it also nudges it to "hear" the expected
# letters, which can hide makhraj mistakes. Set WHISPER_PROMPT=0 for stricter makhraj checks.
USE_PROMPT = os.getenv("WHISPER_PROMPT", "1") == "1"
MAX_LIVE_SESSIONS = int(os.getenv("TAJWEED_MAX_LIVE", "2"))

model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE)
MODEL_LOCK = threading.Lock()
app = FastAPI(title="Tajweed Service")

if not SECRET:
    print("WARNING: TAJWEED_SHARED_SECRET is not set. Live connections are NOT authenticated (fine for local development).")


def transcribe_words(audio: np.ndarray, prompt: str | None = None, live: bool = False) -> list[dict]:
    """Whisper -> [{text, norm, start, end, prob}] with times relative to the start of `audio`."""
    words: list[dict] = []
    with MODEL_LOCK:  # the generator must be consumed while holding the lock
        segments, _ = model.transcribe(
            audio,
            language="ar",
            word_timestamps=True,
            beam_size=1 if live else 5,
            temperature=0.0 if live else [0.0, 0.2, 0.4],
            vad_filter=live,  # live: drop silence so the model cannot invent words
            vad_parameters={"min_silence_duration_ms": 500} if live else None,
            condition_on_previous_text=False,
            initial_prompt=prompt,
        )
        for seg in segments:
            if live and getattr(seg, "no_speech_prob", 0.0) > 0.6:
                continue
            for w in seg.words or []:
                norm = normalize(w.word)
                if norm:
                    words.append({
                        "text": w.word.strip(),
                        "norm": norm,
                        "start": float(w.start),
                        "end": float(w.end),
                        "prob": float(getattr(w, "probability", 1.0)),
                    })
    return words


def build_result(expected: list[dict], heard: list[dict], audio_data: np.ndarray, verse_key: str) -> dict:
    """Final analysis of a whole recording against the expected words."""
    exp_norm = [normalize(w["text"]) for w in expected]

    # ---- align expected words to heard words ----
    pairs = align(exp_norm, heard)

    # ---- per-word status ----
    rows = []
    for i, w in enumerate(expected):
        row = {
            "position": w["position"],
            "status": "missed",
            "similarity": 0.0,
            "heard": None,
            "user_ms": None,
            "issues": [],
        }
        h = pairs.get(i)
        if h is not None:
            sim = similarity(exp_norm[i], h["norm"])
            row["similarity"] = round(sim, 2)
            row["heard"] = h["text"]
            row["user_ms"] = int((h["end"] - h["start"]) * 1000)
            row["status"] = "correct" if sim >= CORRECT_AT else "check" if sim >= CHECK_AT else "missed"
        rows.append(row)

    # ---- duration checks (madd / ghunnah) ----
    ratios = [
        r["user_ms"] / w["ref_ms"]
        for r, w in zip(rows, expected)
        if r["status"] != "missed" and r["user_ms"] and w.get("ref_ms")
    ]
    tempo = statistics.median(ratios) if len(ratios) >= 3 else None

    duration_issues = 0
    if tempo:
        for r, w in zip(rows, expected):
            label = duration_rule(w.get("rules", []))
            if not label or r["status"] == "missed" or not r["user_ms"] or not w.get("ref_ms"):
                continue
            target = w["ref_ms"] * tempo
            ratio = r["user_ms"] / target
            if ratio < TOO_SHORT:
                duration_issues += 1
                r["issues"].append({
                    "rule": label,
                    "group": label.lower(),
                    "type": "too_short",
                    "message": f"{label} sounded short: about {r['user_ms']} ms, expected around {int(target)} ms at your pace. Hold it a little longer.",
                })
            elif ratio > TOO_LONG:
                duration_issues += 1
                r["issues"].append({
                    "rule": label,
                    "group": label.lower(),
                    "type": "too_long",
                    "message": f"{label} sounded too long: about {r['user_ms']} ms, expected around {int(target)} ms at your pace. Shorten it slightly.",
                })

    # ---- qalqalah (experimental) + makhraj hints ----
    qalqalah_issues = 0
    makhraj_issues = 0
    for i, (r, w) in enumerate(zip(rows, expected)):
        h = pairs.get(i)
        if h is None or r["status"] == "missed":
            continue

        if "qalqalah" in w.get("rules", []):
            released = has_release_burst(audio_data, 16000, h["start"], h["end"])
            if released is False:
                qalqalah_issues += 1
                r["issues"].append({
                    "rule": "Qalqalah",
                    "group": "qalqalah",
                    "type": "missing_echo",
                    "message": "Qalqalah echo not detected. When the letter ق ط ب ج د has a sukun, release it with a small bounce, without adding a vowel.",
                })

        for exp_letter, heard_letter, tip in makhraj_hints(exp_norm[i], h["norm"])[:2]:
            makhraj_issues += 1
            r["issues"].append({
                "rule": "Makhraj",
                "group": "makhraj",
                "type": "possible_confusion",
                "message": f"You may have said {heard_letter} instead of {exp_letter}. {tip}",
            })

    # ---- score + summary ----
    points = {"correct": 1.0, "check": 0.5, "missed": 0.0}
    base = sum(points[r["status"]] for r in rows) / len(rows) * 100
    score = max(0, round(base - 3 * duration_issues - 2 * qalqalah_issues - 3 * makhraj_issues))

    n_ok = sum(r["status"] == "correct" for r in rows)
    n_check = sum(r["status"] == "check" for r in rows)
    n_missed = sum(r["status"] == "missed" for r in rows)
    summary = f"{n_ok} of {len(rows)} words matched."
    if n_check:
        summary += f" {n_check} need another listen."
    if n_missed:
        summary += f" {n_missed} were missed or unclear."
    if duration_issues:
        summary += f" {duration_issues} madd or ghunnah length issue(s) found."
    if qalqalah_issues:
        summary += f" {qalqalah_issues} qalqalah echo(es) not heard."
    if makhraj_issues:
        summary += f" {makhraj_issues} possible makhraj mix-up(s)."

    return {
        "verse_key": verse_key,
        "score": score,
        "summary": summary,
        "transcript": " ".join(h["text"] for h in heard),
        "words": rows,
        "not_checked": [],
        "experimental": ["qalqalah", "makhraj"],
    }


def parse_expected(raw) -> list[dict]:
    """Validate the expected-words payload sent by the browser."""
    if not isinstance(raw, list) or not raw or len(raw) > 400:
        raise ValueError("words must be a non-empty list")
    out = []
    for w in raw:
        if not isinstance(w, dict) or not isinstance(w.get("text"), str) or len(w["text"]) > 60:
            raise ValueError("each word needs a text")
        out.append({
            "position": int(w.get("position", len(out) + 1)),
            "text": w["text"],
            "rules": [r for r in (w.get("rules") or []) if isinstance(r, str)][:6],
            "ref_ms": w.get("ref_ms"),
        })
    return out


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_NAME, "live": True, "auth": bool(SECRET)}


@app.post("/analyze")
async def analyze(
    audio: UploadFile = File(...),
    verse_key: str = Form(...),
    words: str = Form(...),
    strict: str = Form("0"),
):
    try:
        expected = parse_expected(json.loads(words))
    except (json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"words is invalid: {exc}")

    suffix = os.path.splitext(audio.filename or "")[1] or ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(await audio.read())
        path = tmp.name

    try:
        audio_data = load_audio(path)
        if len(audio_data) < 16000 * 0.3:
            raise ValueError("the recording is too short")
        use_prompt = USE_PROMPT and strict != "1"
        prompt = " ".join(normalize(w["text"]) for w in expected) if use_prompt else None
        heard = transcribe_words(audio_data, prompt)
    except Exception as exc:  # noqa: BLE001 - report the real reason to Laravel and the console
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Transcription failed: {type(exc).__name__}: {exc}")
    finally:
        os.unlink(path)

    return build_result(expected, heard, audio_data, verse_key)


# ---------------------------------------------------------------------------
# Live recitation
# ---------------------------------------------------------------------------
_live_slots = asyncio.Semaphore(MAX_LIVE_SESSIONS)


async def _safe_send(ws: WebSocket, payload: dict) -> bool:
    try:
        await ws.send_json(payload)
        return True
    except Exception:  # noqa: BLE001 - client already gone
        return False


@app.websocket("/ws/recite")
async def ws_recite(ws: WebSocket):
    if not origin_allowed(ws.headers.get("origin")) or verify_token(ws.query_params.get("token")) is None:
        await ws.close(code=1008)  # policy violation
        return
    await ws.accept()

    if _live_slots.locked():
        await _safe_send(ws, {"type": "error", "message": "The tajweed checker is busy. Please try again in a moment."})
        await ws.close()
        return

    async with _live_slots:
        loop = asyncio.get_running_loop()
        try:
            start = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=15))
            expected = parse_expected(start.get("words"))
            verse_key = str(start.get("verse_key", ""))[:12]
        except Exception as exc:  # noqa: BLE001
            await _safe_send(ws, {"type": "error", "message": f"Could not start: {exc}"})
            await ws.close()
            return

        session = LiveSession(
            expected,
            lambda clip, prompt: transcribe_words(clip, prompt, live=True),
            use_prompt=USE_PROMPT,
        )
        await _safe_send(ws, {"type": "ready"})

        stop = asyncio.Event()
        failed = {"flag": False}

        async def worker():
            while not stop.is_set():
                if session.ready():
                    try:
                        snap = await loop.run_in_executor(None, session.step)
                    except Exception as exc:  # noqa: BLE001
                        traceback.print_exc()
                        failed["flag"] = True
                        await _safe_send(ws, {"type": "error", "message": f"Live analysis failed: {type(exc).__name__}: {exc}"})
                        return
                    if not await _safe_send(ws, {"type": "state", **snap}):
                        return
                else:
                    await asyncio.sleep(0.1)

        task = asyncio.create_task(worker())
        disconnected = False
        try:
            while True:
                msg = await ws.receive()
                if msg["type"] == "websocket.disconnect":
                    disconnected = True
                    break
                if msg.get("bytes"):
                    session.add_pcm16(msg["bytes"])
                    if session.too_long():
                        await _safe_send(ws, {"type": "notice", "message": "Maximum length reached. Finishing up."})
                        break
                elif msg.get("text"):
                    try:
                        if json.loads(msg["text"]).get("type") == "stop":
                            break
                    except json.JSONDecodeError:
                        pass
        finally:
            stop.set()
            await task

        if disconnected or failed["flag"]:
            return

        # Final, authoritative analysis of the complete recording (includes madd / ghunnah /
        # qalqalah / makhraj checks), then close.
        result = None
        try:
            if session.duration >= 0.5:
                audio = session.full_audio()
                prompt = " ".join(normalize(w["text"]) for w in expected) if USE_PROMPT else None
                heard = await loop.run_in_executor(None, transcribe_words, audio, prompt)
                result = await loop.run_in_executor(None, build_result, expected, heard, audio, verse_key)
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            await _safe_send(ws, {"type": "error", "message": f"Final analysis failed: {type(exc).__name__}: {exc}"})
        session.tracker.finish()
        await _safe_send(ws, {"type": "final", "result": result, "tracker": session.tracker.snapshot(None)})
        try:
            await ws.close()
        except Exception:  # noqa: BLE001
            pass