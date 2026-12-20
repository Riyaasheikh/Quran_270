/**
 * Microphone -> 16 kHz mono Int16 PCM chunks, using an AudioWorklet.
 * The worklet code lives in a string so no extra file has to be served.
 */

export const TARGET_RATE = 16000;
export const CHUNK_SAMPLES = 1600; // 100 ms per message

// Runs inside the AudioWorklet thread. Linear-interpolation resampler + level meter.
export const WORKLET_SOURCE = `
class PcmDownsampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${TARGET_RATE};
    this.inIdx = 0;          // number of input samples seen so far
    this.nextOut = 0;        // position (in input samples) of the next output sample
    this.prev = 0;
    this.out = new Int16Array(${CHUNK_SAMPLES});
    this.outLen = 0;
    this.sumSq = 0;
    this.sumN = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      this.sumSq += x * x;
      this.sumN++;
      // emit every output sample that lies between the previous input sample and this one
      while (this.nextOut < this.inIdx) {
        const frac = this.nextOut - (this.inIdx - 1);
        const v = this.prev + (x - this.prev) * frac;
        const c = Math.max(-1, Math.min(1, v));
        this.out[this.outLen++] = c < 0 ? c * 32768 : c * 32767;
        this.nextOut += this.ratio;
        if (this.outLen === this.out.length) {
          const buf = this.out.buffer;
          const level = Math.sqrt(this.sumSq / Math.max(1, this.sumN));
          this.port.postMessage({ pcm: buf, level }, [buf]);
          this.out = new Int16Array(${CHUNK_SAMPLES});
          this.outLen = 0;
          this.sumSq = 0;
          this.sumN = 0;
        }
      }
      this.prev = x;
      this.inIdx++;
    }
    return true;
  }
}
registerProcessor("pcm-downsampler", PcmDownsampler);
`;

/**
 * Start capturing. onChunk(ArrayBuffer of Int16 PCM at 16 kHz), onLevel(0..1).
 * Returns { stop() }.
 */
export async function startPcmCapture({ onChunk, onLevel }) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser cannot access the microphone (needs HTTPS or localhost).");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));

  try {
    await ctx.audioWorklet.addModule(url);
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close();
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "pcm-downsampler");
  node.port.onmessage = (e) => {
    onChunk?.(e.data.pcm);
    onLevel?.(Math.min(1, e.data.level * 4));
  };
  // The node must be connected to something for process() to run; a silent gain keeps it quiet.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(node);
  node.connect(mute);
  mute.connect(ctx.destination);

  return {
    async stop() {
      try {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
      } catch {
        /* already disconnected */
      }
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
    },
  };
}