import { describe, expect, it } from "vitest";
import { resampleTo16k, rms, Segmenter } from "@/renderer/voice/vad";
import { pickVoice } from "@/renderer/voice/speak";

const RATE = 16000;
const tone = (secs: number, amp: number, rate = RATE) => Float32Array.from({ length: Math.floor(secs * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / rate));
const noise = (secs: number, amp: number, rate = RATE) => Float32Array.from({ length: Math.floor(secs * rate) }, () => (Math.random() * 2 - 1) * amp);
const frames = (a: Float32Array, size = 512) => { const out: Float32Array[] = []; for (let i = 0; i + size <= a.length; i += size) out.push(a.subarray(i, i + size)); return out; };
const run = (seg: Segmenter, a: Float32Array, rate = RATE) => frames(a).map((f) => seg.feed(f, rate)).filter((x): x is Float32Array => x !== null);

describe("measuring and converting audio", () => {
  it("measures loudness", () => {
    expect(rms(new Float32Array(100))).toBe(0);
    expect(rms(tone(0.1, 0.5))).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });
  it("resamples to 16 kHz", () => {
    const a = tone(1, 0.5, 48000);
    const b = resampleTo16k(a, 48000);
    expect(b.length).toBe(16000);
    expect(rms(b)).toBeGreaterThan(0.3);
    expect(resampleTo16k(a.subarray(0, 100), 16000).length).toBe(100);
  });
});

describe("finding phrases in a stream", () => {
  it("returns one phrase for speech between silences", () => {
    const seg = new Segmenter();
    const stream = new Float32Array([...noise(1, 0.003), ...tone(1.2, 0.3), ...noise(1.5, 0.003)]);
    const phrases = run(seg, stream);
    expect(phrases).toHaveLength(1);
    expect(phrases[0].length / RATE).toBeGreaterThan(1.2);
    expect(phrases[0].length / RATE).toBeLessThan(2.6);
  });
  it("separates two phrases", () => {
    const seg = new Segmenter();
    const stream = new Float32Array([...noise(0.8, 0.003), ...tone(1, 0.3), ...noise(1.2, 0.003), ...tone(0.8, 0.3), ...noise(1.2, 0.003)]);
    expect(run(seg, stream)).toHaveLength(2);
  });
  it("ignores steady background noise and tiny clicks", () => {
    const seg = new Segmenter();
    expect(run(seg, noise(5, 0.006))).toHaveLength(0);
    expect(run(new Segmenter(), new Float32Array([...noise(1, 0.003), ...tone(0.05, 0.3), ...noise(1.5, 0.003)]))).toHaveLength(0);
  });
  it("cuts a very long phrase", () => {
    const seg = new Segmenter({ maxSpeech: 2 });
    expect(run(seg, new Float32Array([...noise(0.5, 0.003), ...tone(5, 0.3)])).length).toBeGreaterThanOrEqual(1);
  });
  it("adapts to a noisy room", () => {
    const seg = new Segmenter();
    const stream = new Float32Array([...noise(3, 0.02), ...tone(1, 0.4), ...noise(1.5, 0.02)]);
    expect(run(seg, stream)).toHaveLength(1);
  });
});

describe("voice choice", () => {
  const voices = [{ name: "Thomas", lang: "fr-FR" }, { name: "Daniel", lang: "en-GB" }, { name: "Samantha", lang: "en-US" }];
  it("prefers a pleasant English voice and honours a choice", () => {
    expect(pickVoice(voices)?.name).toBe("Samantha");
    expect(pickVoice(voices, "daniel")?.name).toBe("Daniel");
    expect(pickVoice([{ name: "Thomas", lang: "fr-FR" }])?.name).toBe("Thomas");
    expect(pickVoice([])).toBeNull();
  });
});
