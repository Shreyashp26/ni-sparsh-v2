/** Turning a microphone stream into separate spoken phrases, with plain maths. No model, no network. */

export function rms(frame: Float32Array): number {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / Math.max(1, frame.length));
}

/** Converts audio to 16 kHz mono, which speech models expect. Averages when shrinking so it does not alias much. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  if (fromRate === 16000) return samples;
  const ratio = fromRate / 16000;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(samples.length, Math.max(a + 1, Math.floor((i + 1) * ratio)));
    let s = 0;
    for (let j = a; j < b; j++) s += samples[j];
    out[i] = s / (b - a);
  }
  return out;
}

export type SegmenterOptions = {
  /** Quietest level that can count as speech */
  minRms?: number;
  /** How many times louder than the background noise counts as speech */
  ratio?: number;
  /** Silence that ends a phrase, in seconds */
  hangover?: number;
  /** Shortest phrase kept, in seconds */
  minSpeech?: number;
  /** Longest phrase, in seconds */
  maxSpeech?: number;
  /** Audio kept from before the speech started, in seconds */
  preroll?: number;
};

/**
 * Feed it audio frames; it returns a complete phrase (Float32Array at the input rate) when someone stops talking.
 * It learns the background noise level by itself.
 */
export class Segmenter {
  private o: Required<SegmenterOptions>;
  private floor = 0.004;
  private pre: Float32Array[] = [];
  private preLen = 0;
  private buf: Float32Array[] = [];
  private speaking = false;
  private loud = 0;
  private quiet = 0;
  private speechSecs = 0;

  constructor(o: SegmenterOptions = {}) {
    this.o = { minRms: 0.012, ratio: 3, hangover: 0.7, minSpeech: 0.3, maxSpeech: 15, preroll: 0.3, ...o };
  }

  /** Current loudness estimate of the last frame is returned by `level` for the face. */
  level = 0;

  feed(frame: Float32Array, rate: number): Float32Array | null {
    const secs = frame.length / rate;
    const r = rms(frame);
    this.level = Math.min(1, r * 8);
    const isLoud = r > Math.max(this.o.minRms, this.floor * this.o.ratio);

    if (!this.speaking) {
      this.floor += (r - this.floor) * 0.05; // learn the room
      this.pre.push(frame); this.preLen += frame.length;
      while (this.preLen > this.o.preroll * rate && this.pre.length > 1) this.preLen -= this.pre.shift()!.length;
      this.loud = isLoud ? this.loud + 1 : 0;
      if (this.loud >= 2) { this.speaking = true; this.buf = [...this.pre]; this.quiet = 0; this.speechSecs = 0; this.pre = []; this.preLen = 0; }
      return null;
    }

    this.buf.push(frame);
    this.speechSecs += secs;
    this.quiet = isLoud ? 0 : this.quiet + secs;
    if (this.quiet >= this.o.hangover || this.speechSecs >= this.o.maxSpeech) return this.finish();
    return null;
  }

  private finish(): Float32Array | null {
    const frames = this.buf;
    const voiced = this.speechSecs - this.quiet;
    this.buf = []; this.speaking = false; this.loud = 0; this.quiet = 0; this.speechSecs = 0;
    if (voiced < this.o.minSpeech) return null;
    const n = frames.reduce((s, f) => s + f.length, 0);
    const out = new Float32Array(n);
    let k = 0;
    for (const f of frames) { out.set(f, k); k += f.length; }
    return out;
  }

  get active(): boolean { return this.speaking; }
}
