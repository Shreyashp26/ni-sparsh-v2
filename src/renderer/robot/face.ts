/** The robot's moods and how they look. Pure functions, so they can be tested without a screen. */
export type Mood = "idle" | "listening" | "thinking" | "speaking" | "happy" | "error";

export type Face = {
  /** 0 closed, 1 open */
  eyeOpen: number;
  /** Eye width and height as a share of the default */
  eyeW: number;
  eyeH: number;
  /** Where the eyes look, -1 to 1 */
  lookX: number;
  lookY: number;
  /** 0 flat line, 1 wide open */
  mouth: number;
  /** Colour of the eyes and mouth (hex) */
  color: number;
  /** Brightness of the glow */
  glow: number;
  /** Head tilt in radians */
  tilt: number;
};

export const COLORS: Record<Mood, number> = {
  idle: 0x38e8ff,
  listening: 0x5dffa8,
  thinking: 0xb08cff,
  speaking: 0x38e8ff,
  happy: 0xffd166,
  error: 0xff5a6e,
};

export const DEFAULT_FACE: Face = { eyeOpen: 1, eyeW: 1, eyeH: 1, lookX: 0, lookY: 0, mouth: 0, color: COLORS.idle, glow: 1, tilt: 0 };

/** Moves a number toward its target. Frame-rate independent. */
export function approach(cur: number, target: number, dt: number, rate = 10): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

/** Eyes close briefly now and then. Returns 1 (open) down to 0.05 (closed). */
export function blink(t: number): number {
  const period = 3.4 + 1.1 * Math.sin(Math.floor(t / 3.4) * 12.9898); // slightly uneven gaps
  const phase = t % period;
  const d = 0.16;
  if (phase > d) return 1;
  const x = phase / d; // 0..1 over the blink
  return Math.max(0.05, Math.abs(2 * x - 1));
}

/** A speech-like loudness between 0 and 1: a few overlapping waves, so it never looks like a loop. */
export function speechLevel(t: number): number {
  const v = 0.5 + 0.25 * Math.sin(t * 11.3) + 0.15 * Math.sin(t * 17.9 + 1.3) + 0.1 * Math.sin(t * 5.1 + 0.4);
  const gate = Math.sin(t * 2.7) > -0.55 ? 1 : 0.12; // pauses between words
  return Math.min(1, Math.max(0, v * gate));
}

/** The face the robot is heading toward for a mood, at time t (seconds). `level` is real loudness if known. */
export function targetFor(mood: Mood, t: number, level?: number): Face {
  const base = { ...DEFAULT_FACE, color: COLORS[mood] };
  switch (mood) {
    case "idle":
      return { ...base, eyeOpen: blink(t), glow: 0.9 + 0.1 * Math.sin(t * 1.6), mouth: 0.02 };
    case "listening":
      return { ...base, eyeOpen: blink(t * 0.6), eyeW: 1.12, eyeH: 1.2, glow: 1.2 + 0.25 * Math.sin(t * 5), mouth: 0.08 + (level ?? 0) * 0.25, tilt: 0.05 };
    case "thinking":
      return { ...base, eyeOpen: 0.85, eyeH: 0.75, lookX: Math.sin(t * 2.2) * 0.9, lookY: 0.35 + 0.1 * Math.sin(t * 4.4), glow: 1 + 0.3 * Math.sin(t * 6), mouth: 0.0, tilt: -0.06 };
    case "speaking":
      return { ...base, eyeOpen: blink(t * 0.8), glow: 1.15, mouth: level ?? speechLevel(t), lookY: 0.02 };
    case "happy":
      return { ...base, eyeOpen: 1, eyeH: 0.45, eyeW: 1.15, glow: 1.3, mouth: 0.35 + 0.05 * Math.sin(t * 8), lookY: -0.05, tilt: 0.04 * Math.sin(t * 6) };
    case "error":
      return { ...base, eyeOpen: 0.7, eyeH: 0.6, glow: 1.1 + 0.4 * Math.sin(t * 18), mouth: 0.0, tilt: 0.09 * Math.sin(t * 22) };
  }
}

/** Mixes two colours (hex) by amount a in [0,1]. */
export function mixColor(a: number, b: number, k: number): number {
  const ch = (c: number, s: number) => (c >> s) & 255;
  const m = (s: number) => {
    const from = ch(a, s), to = ch(b, s);
    const r = Math.round(from + (to - from) * k);
    // Never stall one step short of the target because of rounding.
    return r === from && to !== from && k > 0 ? from + Math.sign(to - from) : r;
  };
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** One step toward `goal`. Colours are mixed per channel. */
export function stepFace(cur: Face, goal: Face, dt: number): Face {
  return {
    eyeOpen: approach(cur.eyeOpen, goal.eyeOpen, dt, 28),
    eyeW: approach(cur.eyeW, goal.eyeW, dt, 8),
    eyeH: approach(cur.eyeH, goal.eyeH, dt, 8),
    lookX: approach(cur.lookX, goal.lookX, dt, 8),
    lookY: approach(cur.lookY, goal.lookY, dt, 8),
    mouth: approach(cur.mouth, goal.mouth, dt, 18),
    color: mixColor(cur.color, goal.color, 1 - Math.exp(-6 * dt)),
    glow: approach(cur.glow, goal.glow, dt, 10),
    tilt: approach(cur.tilt, goal.tilt, dt, 6),
  };
}

/** How long a spoken sentence takes, in seconds, for mouth animation when real audio levels are not available. */
export function speakSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, words * 0.38);
}
