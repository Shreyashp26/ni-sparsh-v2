import { resampleTo16k, Segmenter } from "./vad";

/**
 * Speech to text that runs on this computer: Whisper through transformers.js.
 * The first use downloads the model (about 80 MB for base.en) once and keeps it; after that it works offline.
 */
type Asr = (audio: Float32Array) => Promise<{ text: string }>;
let asr: Promise<Asr> | null = null;

export function loadWhisper(model = "Xenova/whisper-base.en", onProgress?: (p: number) => void): Promise<Asr> {
  asr ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.allowLocalModels = false;
    const p = await pipeline("automatic-speech-recognition", model, {
      progress_callback: (e: { status?: string; progress?: number }) => { if (e.status === "progress" && typeof e.progress === "number") onProgress?.(e.progress); },
    });
    return (audio: Float32Array) => p(audio, { chunk_length_s: 30 }) as Promise<{ text: string }>;
  })();
  asr.catch(() => { asr = null; });
  return asr;
}

export async function transcribe(audio16k: Float32Array, model?: string): Promise<string> {
  const run = await loadWhisper(model);
  const { text } = await run(audio16k);
  // Whisper writes things like [BLANK_AUDIO] or (silence) for quiet clips.
  return text.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

export type MicHandle = { stop: () => Promise<Float32Array>; level: () => number };

/** Records until stop() is called (push to talk). Returns 16 kHz audio. */
export async function recordOnce(): Promise<MicHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let level = 0;
  proc.onaudioprocess = (e) => {
    const f = new Float32Array(e.inputBuffer.getChannelData(0));
    chunks.push(f);
    let s = 0; for (const x of f) s += x * x;
    level = Math.min(1, Math.sqrt(s / f.length) * 8);
  };
  src.connect(proc); proc.connect(ctx.destination);
  return {
    level: () => level,
    stop: async () => {
      proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop());
      const rate = ctx.sampleRate; await ctx.close();
      const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
      let k = 0; for (const c of chunks) { all.set(c, k); k += c.length; }
      return resampleTo16k(all, rate);
    },
  };
}

/** Always listening: calls onPhrase with 16 kHz audio each time someone finishes a sentence. */
export async function listenHandsFree(onPhrase: (audio16k: Float32Array) => void, onLevel?: (l: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const seg = new Segmenter();
  proc.onaudioprocess = (e) => {
    const phrase = seg.feed(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate);
    onLevel?.(seg.level);
    if (phrase) onPhrase(resampleTo16k(phrase, ctx.sampleRate));
  };
  src.connect(proc); proc.connect(ctx.destination);
  return () => { proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); };
}
