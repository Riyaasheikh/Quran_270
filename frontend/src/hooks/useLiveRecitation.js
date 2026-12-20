import { useCallback, useEffect, useRef, useState } from "react";
import api from "../lib/axios";
import { startPcmCapture } from "./pcmCapture";

export class LiveUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.code = "LIVE_UNAVAILABLE";
  }
}

export class MicError extends Error {
  constructor(message) {
    super(message);
    this.code = "MIC";
  }
}

const EMPTY = {
  status: "idle", // idle | connecting | listening | finishing | done
  words: {}, // position -> { status, heard, similarity, confidence, issue }
  active: null, // position of the word being spoken now
  speaking: false,
  level: 0, // microphone level 0..1
  notice: null, // { type, message, id } shown briefly
  final: null, // the final message from the server
  error: null,
};

/**
 * Live recitation: microphone -> WebSocket -> word-by-word states.
 *   start({ verseKey, words })  throws LiveUnavailableError or MicError
 *   stop()                      resolves with the server's final message (or null)
 *   cancel()                    drop everything
 */
export default function useLiveRecitation() {
  const [state, setState] = useState(EMPTY);
  const wsRef = useRef(null);
  const capRef = useRef(null);
  const waiterRef = useRef(null);
  const noticeTimer = useRef(null);
  const levelAt = useRef(0);
  const doneRef = useRef(false);

  const teardown = useCallback(async () => {
    clearTimeout(noticeTimer.current);
    const cap = capRef.current;
    capRef.current = null;
    await cap?.stop();
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }, []);

  const showNotice = useCallback((type, message) => {
    setState((s) => ({ ...s, notice: { type, message, id: Date.now() } }));
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setState((s) => ({ ...s, notice: null })), 6000);
  }, []);

  const start = useCallback(
    async ({ verseKey, words }) => {
      await teardown();
      doneRef.current = false;
      setState({ ...EMPTY, status: "connecting" });

      const fail = async (error) => {
        await teardown();
        setState(EMPTY);
        throw error;
      };

      // 1) a short-lived signed token from Laravel
      let tokenData;
      try {
        tokenData = (await api.post("/api/tajweed/live-token")).data;
        if (!tokenData?.url || !tokenData?.token) throw new Error("bad token response");
      } catch {
        return fail(new LiveUnavailableError("Could not get a live session token."));
      }

      // 2) open the socket
      const url = `${tokenData.url}${tokenData.url.includes("?") ? "&" : "?"}token=${encodeURIComponent(tokenData.token)}`;
      let ws;
      try {
        ws = await new Promise((resolve, reject) => {
          const socket = new WebSocket(url);
          socket.binaryType = "arraybuffer";
          const timer = setTimeout(() => {
            socket.close();
            reject(new Error("timeout"));
          }, 6000);
          socket.onopen = () => {
            clearTimeout(timer);
            resolve(socket);
          };
          socket.onerror = () => {
            clearTimeout(timer);
            reject(new Error("socket error"));
          };
        });
      } catch {
        return fail(new LiveUnavailableError("Could not reach the live checker."));
      }
      wsRef.current = ws;

      // 3) handshake: send the verse, wait for "ready"
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("no ready")), 10000);
          ws.onmessage = (e) => {
            let m;
            try {
              m = JSON.parse(e.data);
            } catch {
              return;
            }
            if (m.type === "ready") {
              clearTimeout(timer);
              resolve();
            } else if (m.type === "error") {
              clearTimeout(timer);
              reject(new Error(m.message));
            }
          };
          ws.onclose = () => {
            clearTimeout(timer);
            reject(new Error("closed"));
          };
          ws.send(JSON.stringify({ type: "start", verse_key: verseKey, words }));
        });
      } catch (err) {
        return fail(new LiveUnavailableError(err.message || "Handshake failed."));
      }

      // 4) real handlers
      ws.onmessage = (e) => {
        let m;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.type === "state") {
          setState((s) => ({ ...s, words: m.words || {}, active: m.active ?? null, speaking: !!m.speaking }));
          const last = (m.events || []).slice(-1)[0];
          if (last) showNotice(last.type, last.message);
        } else if (m.type === "final") {
          doneRef.current = true;
          setState((s) => ({
            ...s,
            status: "done",
            final: m,
            words: m.tracker?.words ?? s.words,
            active: null,
            speaking: false,
            level: 0,
          }));
          waiterRef.current?.(m);
          waiterRef.current = null;
        } else if (m.type === "error") {
          setState((s) => ({ ...s, error: m.message }));
        } else if (m.type === "notice") {
          showNotice("info", m.message);
        }
      };
      ws.onclose = () => {
        if (doneRef.current) return;
        setState((s) => ({ ...s, status: "idle", error: s.error || "The live connection was closed." }));
        waiterRef.current?.(null);
        waiterRef.current = null;
      };

      // 5) microphone -> 16 kHz PCM -> socket
      try {
        capRef.current = await startPcmCapture({
          onChunk: (buf) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(buf);
          },
          onLevel: (level) => {
            const now = performance.now();
            if (now - levelAt.current > 120) {
              levelAt.current = now;
              setState((s) => ({ ...s, level }));
            }
          },
        });
      } catch (err) {
        return fail(new MicError(err?.message || "Microphone access was blocked."));
      }

      setState((s) => ({ ...s, status: "listening" }));
    },
    [teardown, showNotice]
  );

  const stop = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws) return null;
    setState((s) => ({ ...s, status: "finishing", level: 0, speaking: false }));
    const cap = capRef.current;
    capRef.current = null;
    await cap?.stop();

    const finalMessage = new Promise((resolve) => {
      waiterRef.current = resolve;
      setTimeout(() => resolve(null), 90000); // the final analysis can take a while on a CPU
    });
    try {
      ws.send(JSON.stringify({ type: "stop" }));
    } catch {
      waiterRef.current = null;
      await teardown();
      return null;
    }
    const m = await finalMessage;
    await teardown();
    return m;
  }, [teardown]);

  const cancel = useCallback(async () => {
    doneRef.current = true;
    waiterRef.current?.(null);
    waiterRef.current = null;
    await teardown();
    setState(EMPTY);
  }, [teardown]);

  const reset = useCallback(() => setState(EMPTY), []);

  useEffect(() => () => void teardown(), [teardown]);

  return { ...state, start, stop, cancel, reset };
}