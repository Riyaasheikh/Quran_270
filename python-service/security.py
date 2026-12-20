"""
Short-lived connection tokens for the live WebSocket.

Laravel signs a small JSON payload (expiry time + user id) with a secret shared with this
service. The browser gets the token from Laravel and presents it here, so only people who
went through your site can open a live session. If TAJWEED_SHARED_SECRET is not set the
check is skipped (local development only).
"""
import base64
import hashlib
import hmac
import json
import os
import time

SECRET = os.getenv("TAJWEED_SHARED_SECRET", "")
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv("TAJWEED_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
]


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_token(payload: dict, secret: str) -> str:
    """Same format Laravel produces (used by the tests)."""
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64e(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def verify_token(token: str | None, secret: str = SECRET) -> dict | None:
    if not secret:
        return {"dev": True}
    if not token or "." not in token:
        return None
    body, sig = token.split(".", 1)
    expected = _b64e(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expected, sig):
        return None
    try:
        payload = json.loads(_b64d(body))
    except Exception:  # noqa: BLE001
        return None
    if float(payload.get("exp", 0)) < time.time():
        return None
    return payload


def origin_allowed(origin: str | None) -> bool:
    # Browsers always send Origin on WebSocket connections.
    return origin is None or origin in ALLOWED_ORIGINS