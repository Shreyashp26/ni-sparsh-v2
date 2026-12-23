import { describe, expect, it } from "vitest";
import { approach, blink, COLORS, DEFAULT_FACE, mixColor, speakSeconds, speechLevel, stepFace, targetFor, type Mood } from "@/renderer/robot/face";

const moods: Mood[] = ["idle", "listening", "thinking", "speaking", "happy", "error"];

describe("robot face", () => {
  it("blinks briefly and stays open most of the time", () => {
    let closed = 0;
    const n = 6000;
    for (let i = 0; i < n; i++) if (blink(i / 100) < 0.5) closed++;
    expect(closed / n).toBeGreaterThan(0.005);
    expect(closed / n).toBeLessThan(0.08);
    for (let i = 0; i < n; i++) { const b = blink(i / 100); expect(b).toBeGreaterThanOrEqual(0.05); expect(b).toBeLessThanOrEqual(1); }
  });
  it("makes speech-like levels in range, with pauses", () => {
    let low = 0, high = 0;
    for (let i = 0; i < 3000; i++) { const v = speechLevel(i / 100); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); if (v < 0.15) low++; if (v > 0.6) high++; }
    expect(low).toBeGreaterThan(50);
    expect(high).toBeGreaterThan(200);
  });
  it("gives every mood its own colour and valid numbers at any time", () => {
    expect(new Set(moods.map((m) => COLORS[m])).size).toBe(5); // speaking shares idle's cyan
    for (const m of moods) for (let t = 0; t < 20; t += 0.37) {
      const f = targetFor(m, t);
      for (const [k, v] of Object.entries(f)) expect(Number.isFinite(v), `${m}.${k}`).toBe(true);
      expect(f.eyeOpen).toBeGreaterThan(0);
      expect(f.mouth).toBeGreaterThanOrEqual(0);
      expect(f.mouth).toBeLessThanOrEqual(1);
    }
  });
  it("opens the mouth when speaking and keeps it shut when thinking", () => {
    let s = 0, th = 0;
    for (let t = 0; t < 10; t += 0.05) { s = Math.max(s, targetFor("speaking", t).mouth); th = Math.max(th, targetFor("thinking", t).mouth); }
    expect(s).toBeGreaterThan(0.6);
    expect(th).toBe(0);
    expect(targetFor("speaking", 1, 0.9).mouth).toBe(0.9); // real loudness wins
  });
  it("moves smoothly toward a goal and settles", () => {
    expect(approach(0, 1, 0.016)).toBeGreaterThan(0);
    expect(approach(0, 1, 0.016)).toBeLessThan(0.2);
    expect(approach(0, 1, 5)).toBeCloseTo(1, 3);
    let f = DEFAULT_FACE;
    const goal = targetFor("error", 0);
    for (let i = 0; i < 300; i++) f = stepFace(f, goal, 1 / 60);
    expect(f.color).toBe(COLORS.error);
    expect(f.eyeH).toBeCloseTo(goal.eyeH, 2);
  });
  it("mixes colours", () => {
    expect(mixColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixColor(0xff0000, 0x0000ff, 0)).toBe(0xff0000);
    expect(mixColor(0xff0000, 0x0000ff, 1)).toBe(0x0000ff);
  });
  it("estimates how long a sentence takes to say", () => {
    expect(speakSeconds("")).toBe(1);
    expect(speakSeconds("one two three four five six seven eight nine ten")).toBeCloseTo(3.8, 1);
  });
});
