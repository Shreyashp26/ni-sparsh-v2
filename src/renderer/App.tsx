import { useCallback, useEffect, useRef, useState } from "react";
import { Robot } from "./robot/Robot";
import type { Mood } from "./robot/face";
import { speakSeconds } from "./robot/face";
import { ask, isDesktop, pollDemoReminders, type Reply } from "./api";
import { speak } from "./voice/speak";

type Msg = { id: number; from: "you" | "rizzy"; text: string; source?: Reply["source"]; ran?: string[] };

const SUGGESTIONS = [
  "Open WPS",
  "Remind me to stretch in 10 minutes",
  "Take a screenshot",
  "Search the web for Berlin weather",
  "Write a document called Meeting notes",
  "What time is it?",
];

const SOURCE_LABEL: Record<Reply["source"], string> = { rules: "instant rule", ollama: "local model", gemini: "Gemini", system: "system" };

export function App() {
  const [msgs, setMsgs] = useState<Msg[]>([{ id: 0, from: "rizzy", text: "Hi, I'm Rizzy. Tell me what to do on your computer. I ask before I type, press keys or close anything." }]);
  const [mood, setMood] = useState<Mood>("idle");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Reply["pending"]>();
  const [voiceOn, setVoiceOn] = useState(true);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState("");
  const idRef = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const micLevel = useRef<(() => number) | null>(null);
  const speaking = useRef(false);
  const stopRec = useRef<null | (() => Promise<Float32Array>)>(null);
  const voiceRef = useRef(voiceOn);
  voiceRef.current = voiceOn;

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, pending]);

  const say = useCallback((text: string, happy = false) => {
    setMsgs((m) => [...m, { id: idRef.current++, from: "rizzy", text }]);
    if (!voiceRef.current) { setMood(happy ? "happy" : "idle"); return; }
    const secs = speakSeconds(text);
    speaking.current = true;
    setMood("speaking");
    const h = speak(text, { onStart: () => setMood("speaking") });
    // If this machine has no voice, the mouth still moves for roughly as long as the sentence takes.
    const fallback = setTimeout(() => { if (!window.speechSynthesis?.speaking) { speaking.current = false; setMood("idle"); } }, secs * 1000 + 400);
    h.done.then(() => { clearTimeout(fallback); speaking.current = false; setMood(happy ? "happy" : "idle"); if (happy) setTimeout(() => setMood("idle"), 1500); });
  }, []);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    setInput(""); setBusy(true); setMood("thinking"); setNote("");
    setMsgs((m) => [...m, { id: idRef.current++, from: "you", text }]);
    try {
      const r = await ask(text);
      setPending(r.pending);
      setMsgs((m) => [...m, { id: idRef.current++, from: "rizzy", text: r.say, source: r.source, ran: r.ran }]);
      setBusy(false);
      if (!voiceRef.current) { setMood(r.ran.length ? "happy" : "idle"); if (r.ran.length) setTimeout(() => setMood("idle"), 1500); }
      else {
        speaking.current = true; setMood("speaking");
        const h = speak(r.say);
        const fb = setTimeout(() => { if (!window.speechSynthesis?.speaking) { speaking.current = false; setMood("idle"); } }, speakSeconds(r.say) * 1000 + 400);
        h.done.then(() => { clearTimeout(fb); speaking.current = false; setMood(r.ran.length ? "happy" : "idle"); if (r.ran.length) setTimeout(() => setMood("idle"), 1500); });
      }
    } catch (e) {
      setBusy(false); setMood("error");
      setMsgs((m) => [...m, { id: idRef.current++, from: "rizzy", text: "I could not reach my own brain. " + (e instanceof Error ? e.message : "") }]);
      setTimeout(() => setMood("idle"), 2000);
    }
  }, [busy]);

  // reminders: the desktop shell pushes them; the browser demo asks.
  useEffect(() => {
    const off = window.rizzy?.onSpeak?.((t) => say(t, true));
    let timer: ReturnType<typeof setInterval> | undefined;
    if (!isDesktop()) timer = setInterval(async () => { for (const t of await pollDemoReminders()) say(t, true); }, 3000);
    return () => { off?.(); if (timer) clearInterval(timer); };
  }, [say]);

  // Voice: push to talk. Whisper runs on this computer and loads the first time you use the mic.
  const toggleMic = useCallback(async () => {
    if (listening && stopRec.current) {
      setListening(false); setMood("thinking"); setNote("Listening done, working out what you said…");
      try {
        const audio = await stopRec.current(); stopRec.current = null; micLevel.current = null;
        const { transcribe } = await import("./voice/stt");
        const text = await transcribe(audio);
        setNote("");
        if (text) await send(text); else { setMood("idle"); setNote("I did not catch that."); }
      } catch (e) { setMood("error"); setNote("Voice input failed: " + (e instanceof Error ? e.message : String(e)) + ". The first use needs internet to download the speech model once."); setTimeout(() => setMood("idle"), 2000); }
      return;
    }
    try {
      window.speechSynthesis?.cancel();
      const { recordOnce, loadWhisper } = await import("./voice/stt");
      void loadWhisper(undefined, (p) => setNote(`Getting my ears ready… ${Math.round(p)}%`)).then(() => setNote((n) => (n.startsWith("Getting") ? "" : n))).catch(() => setNote("Could not load the speech model. Check your internet for the first use."));
      const h = await recordOnce();
      stopRec.current = h.stop; micLevel.current = h.level;
      setListening(true); setMood("listening");
    } catch (e) { setNote("Microphone not available: " + (e instanceof Error ? e.message : String(e))); setMood("error"); setTimeout(() => setMood("idle"), 2000); }
  }, [listening, send]);

  useEffect(() => window.rizzy?.onToggleListen?.(() => { void toggleMic(); }), [toggleMic]);

  // ?mood=thinking pins the face to one mood in the browser demo (used for the README pictures).
  const pinned = !isDesktop() ? (new URLSearchParams(window.location.search).get("mood") as Mood | null) : null;
  const level = useCallback(() => (listening ? micLevel.current?.() : undefined), [listening]);

  return (
    <div className="h-full grid grid-cols-1 md:grid-cols-[minmax(320px,1fr)_minmax(380px,460px)] bg-[#060a13]">
      <section className="relative min-h-0 drag">
        <Robot mood={pinned ?? mood} level={level} className="absolute inset-0" />
        <div className="absolute top-4 left-5 flex items-center gap-2 nodrag select-none">
          <span className="text-lg font-semibold tracking-wide">Rizzy</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full border border-cyan-400/30 text-cyan-200/80">{isDesktop() ? "on this Mac" : "demo, nothing touches your computer"}</span>
        </div>
        <div className="absolute bottom-4 left-0 right-0 text-center text-xs text-slate-400 select-none" data-testid="mood">{mood === "idle" ? "ready" : mood}</div>
      </section>

      <section className="flex flex-col min-h-0 border-l border-white/5 bg-[#0a1020]/90 backdrop-blur">
        <div className="flex-1 min-h-0 overflow-y-auto scroll p-4 space-y-3" data-testid="chat">
          {msgs.map((m) => (
            <div key={m.id} className={`rise flex ${m.from === "you" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-snug ${m.from === "you" ? "bg-cyan-500/90 text-slate-950" : "bg-white/[0.06] text-slate-100"}`}>
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.from === "rizzy" && m.source && (
                  <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">
                    {SOURCE_LABEL[m.source]}{m.ran && m.ran.length > 0 ? ` · ran ${m.ran.join(", ")}` : ""}
                  </div>
                )}
              </div>
            </div>
          ))}
          {pending && (
            <div className="rise rounded-2xl border border-amber-300/40 bg-amber-300/10 p-3.5" data-testid="approval">
              <div className="text-[11px] uppercase tracking-wider text-amber-200/90 mb-1">Needs your OK</div>
              <div className="text-sm mb-3">{pending.summary}</div>
              <div className="flex gap-2">
                <button onClick={() => void send("yes")} className="px-4 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-medium text-sm hover:bg-emerald-300">Approve</button>
                <button onClick={() => void send("no")} className="px-4 py-1.5 rounded-lg bg-white/10 text-sm hover:bg-white/20">Cancel</button>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="px-4 pb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button key={s} onClick={() => void send(s)} disabled={busy} className="text-[12px] px-2.5 py-1 rounded-full border border-white/10 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 disabled:opacity-40">{s}</button>
          ))}
        </div>
        {note && <div className="px-4 pb-1 text-xs text-slate-400" data-testid="note">{note}</div>}

        <form className="p-4 pt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <button type="button" onClick={() => void toggleMic()} aria-label={listening ? "Stop listening" : "Talk to Rizzy"} title={listening ? "Stop" : "Talk"}
            className={`shrink-0 h-10 w-10 rounded-full grid place-items-center border ${listening ? "bg-emerald-400 text-slate-950 border-emerald-300 pulse" : "border-white/15 text-slate-200 hover:border-cyan-400/60"}`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Tell Rizzy what to do…" aria-label="Message Rizzy"
            className="flex-1 h-10 rounded-full bg-white/[0.06] border border-white/10 px-4 text-sm outline-none focus:border-cyan-400/60 placeholder:text-slate-500" />
          <button type="button" onClick={() => { setVoiceOn((v) => !v); window.speechSynthesis?.cancel(); }} aria-pressed={voiceOn} title={voiceOn ? "Voice replies on" : "Voice replies off"}
            className={`shrink-0 h-10 w-10 rounded-full grid place-items-center border border-white/15 ${voiceOn ? "text-cyan-200" : "text-slate-500"}`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 9v6h4l5 4V5L8 9H4z" />{voiceOn ? <path d="M16.5 8.5a5 5 0 0 1 0 7" /> : <path d="M17 9l5 6M22 9l-5 6" />}</svg>
          </button>
          <button type="submit" disabled={busy || !input.trim()} className="shrink-0 h-10 px-4 rounded-full bg-cyan-400 text-slate-950 text-sm font-medium disabled:opacity-40">Send</button>
        </form>
      </section>
    </div>
  );
}
