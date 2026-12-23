/** Spoken answers, using the voices already on the Mac (nothing is sent anywhere). */
export function pickVoice(voices: Array<{ name: string; lang: string; localService?: boolean }>, preferred?: string): { name: string; lang: string } | null {
  if (!voices.length) return null;
  if (preferred) { const v = voices.find((x) => x.name.toLowerCase() === preferred.toLowerCase()); if (v) return v; }
  const english = voices.filter((v) => /^en[-_]/i.test(v.lang));
  const order = [/samantha/i, /ava|allison|susan|serena|karen|daniel|moira/i, /premium|enhanced/i];
  for (const re of order) { const v = english.find((x) => re.test(x.name)); if (v) return v; }
  return english.find((v) => v.localService) ?? english[0] ?? voices[0];
}

export type SpeakHandle = { done: Promise<void>; cancel: () => void };

export function speak(text: string, hooks: { onStart?: () => void; voice?: string } = {}): SpeakHandle {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return { done: Promise.resolve(), cancel: () => {} };
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(synth.getVoices(), hooks.voice);
  if (v) { const real = synth.getVoices().find((x) => x.name === v.name); if (real) { u.voice = real; u.lang = real.lang; } }
  u.rate = 1.03; u.pitch = 1.05;
  const done = new Promise<void>((resolve) => {
    u.onstart = () => hooks.onStart?.();
    u.onend = () => resolve();
    u.onerror = () => resolve();
  });
  synth.speak(u);
  return { done, cancel: () => synth.cancel() };
}
