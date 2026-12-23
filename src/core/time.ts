/** Understands the time phrases people say to an assistant. All times are the user's local time. */

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fortyfive: 45, sixty: 60,
};
const UNIT_MS: Record<string, number> = { second: 1000, sec: 1000, minute: 60_000, min: 60_000, hour: 3_600_000, hr: 3_600_000, day: 86_400_000 };

export type When = { at: Date; rest: string };

const num = (s: string): number | null => {
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  return WORDS[s.toLowerCase().replace(/[-\s]/g, "")] ?? null;
};

/** Finds one time expression in `text`, returns the moment and the text without it. Null if there is none. */
export function parseWhen(text: string, now: Date): When | null {
  const t = text.trim();

  // "in half an hour", "in 10 minutes", "in an hour", "in two hours"
  const half = /\bin\s+half\s+an?\s+hour\b/i.exec(t);
  if (half) return { at: new Date(now.getTime() + 30 * 60_000), rest: cut(t, half) };
  const rel = /\b(?:in|for|after)\s+(\d+(?:\.\d+)?|[a-z-]+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/i.exec(t);
  if (rel) {
    const n = num(rel[1]);
    const unit = UNIT_MS[rel[2].toLowerCase().replace(/s$/, "")];
    if (n !== null && unit) return { at: new Date(now.getTime() + n * unit), rest: cut(t, rel) };
  }

  // "tomorrow at 9", "today at 5:30 pm", "at 7am", "tonight", "tomorrow morning"
  const day = /\b(tomorrow|today|tonight)\b/i.exec(t);
  const clock = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)|\bat\s+(\d{1,2})(?::(\d{2}))?(?=\W|$)/i.exec(t);
  const part = /\b(morning|afternoon|evening|night)\b/i.exec(t);

  if (!clock && !day && !part) return null;

  let h: number, m = 0, explicitTime = false;
  if (clock) {
    explicitTime = true;
    const hh = Number(clock[1] ?? clock[4]);
    m = Number(clock[2] ?? clock[5] ?? 0);
    const ap = (clock[3] ?? "").toLowerCase().replace(/\./g, "");
    if (hh > 23 || m > 59) return null;
    h = hh;
    if (ap === "pm" && hh < 12) h = hh + 12;
    if (ap === "am" && hh === 12) h = 0;
    // "at 5" with no am/pm: assume the next 5 o'clock
    if (!ap && hh >= 1 && hh <= 11) {
      if (day?.[1].toLowerCase() === "tomorrow") {
        h = hh >= 7 ? hh : hh + 12; // "tomorrow at 9" is morning, "tomorrow at 5" is evening
      } else {
        const cand = new Date(now); cand.setHours(hh, m, 0, 0);
        const cand12 = new Date(now); cand12.setHours(hh + 12, m, 0, 0);
        h = cand > now ? hh : cand12 > now ? hh + 12 : hh;
      }
    }
  } else {
    const p = (part?.[1] ?? (day?.[1].toLowerCase() === "tonight" ? "night" : "morning")).toLowerCase();
    h = p === "morning" ? 9 : p === "afternoon" ? 15 : p === "evening" ? 18 : 20;
  }

  const at = new Date(now);
  at.setHours(h, m, 0, 0);
  const d = day?.[1].toLowerCase();
  if (d === "tomorrow") at.setDate(at.getDate() + 1);
  else if (!d && at <= now) at.setDate(at.getDate() + 1); // bare "at 7am" that already passed means tomorrow
  else if (d === "today" && at <= now) return null;

  let rest = t;
  for (const m2 of [clock, day, part && !explicitTime ? part : null, part && explicitTime ? part : null]) {
    if (m2) rest = rest.replace(m2[0], " ");
  }
  return { at, rest: tidy(rest) };
}

function cut(t: string, m: RegExpExecArray): string {
  return tidy(t.slice(0, m.index) + " " + t.slice(m.index + m[0].length));
}
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,.-]+|[\s,.-]+$/g, "").replace(/\b(at|on|in|for)$/i, "").trim();

/** "in 10 minutes", "tomorrow at 9:00" ... used when Rizzy repeats a reminder back. */
export function describeWhen(at: Date, now: Date): string {
  const diff = at.getTime() - now.getTime();
  if (diff < 90_000) return `in ${Math.max(1, Math.round(diff / 1000))} seconds`;
  if (diff < 3_600_000) return `in ${Math.round(diff / 60_000)} minutes`;
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const sameDay = at.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 86_400_000).toDateString() === at.toDateString();
  return sameDay ? `at ${time}` : tomorrow ? `tomorrow at ${time}` : `on ${at.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} at ${time}`;
}
