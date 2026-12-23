import { parseWhen } from "./time";
import { SITES, type ToolCall } from "./tools";

export type Plan = { calls: ToolCall[]; reply?: string };

/** Politeness and the assistant's own name are not part of the command. */
export function clean(input: string): string {
  let s = input.trim().replace(/[.!?]+$/g, "").replace(/\s+/g, " ");
  for (let i = 0; i < 3; i++) {
    s = s
      .replace(/^(?:hey|hi|ok|okay|yo)[ ,]+(?:rizzy|rizzi|risi)[ ,]*/i, "")
      .replace(/^(?:rizzy|rizzi)[ ,]+/i, "")
      .replace(/^(?:please|can you|could you|would you|will you|i want you to|i need you to|i would like you to|i'd like you to|i want to|i'd like to|i need to|let's|lets)[ ,]+/i, "")
      .replace(/[ ,]+(?:please|for me|now)$/i, "");
  }
  return s.trim();
}

const FORMAT_WORDS = "word|wps|wps writer|excel|spreadsheet|sheet|document|doc|docx|xlsx|wps spreadsheet";
const toFormat = (w: string): "docx" | "xlsx" => (/excel|spreadsheet|sheet|xlsx/i.test(w) ? "xlsx" : "docx");
const call = (tool: string, args: Record<string, unknown>): Plan => ({ calls: [{ tool, args }] });

/**
 * Commands that can be understood with plain rules: fast, offline and predictable.
 * Returns null when the sentence needs the language model.
 */
export function matchRules(input: string, now: Date): Plan | null {
  const s = clean(input);
  const l = s.toLowerCase();
  let m: RegExpExecArray | null;
  if (!s) return null;

  // reminders and timers
  if ((m = /^(?:remind me|set (?:a |an )?reminder|add (?:a |an )?reminder|create (?:a |an )?reminder|reminder)\b[ ,:]*(.*)$/i.exec(s))) {
    const body = m[1].replace(/^(?:to|that|about|for)\s+/i, "");
    const when = parseWhen(body, now);
    if (!when) return { calls: [], reply: "When should I remind you?" };
    const text = when.rest.replace(/^(?:to|that|about|for)\s+/i, "").trim() || "Reminder";
    return call("add_reminder", { text: text.charAt(0).toUpperCase() + text.slice(1), at: when.at.toISOString() });
  }
  if ((m = /^(?:set|create|add)\s+(?:an?\s+)?alarm\b(.*)$/i.exec(s))) {
    const when = parseWhen(m[1], now);
    return when ? call("add_reminder", { text: "Alarm", at: when.at.toISOString() }) : { calls: [], reply: "What time should I set it for?" };
  }
  if ((m = /^(?:wake me up|wake me)\b(.*)$/i.exec(s))) {
    const when = parseWhen(m[1], now);
    return when ? call("add_reminder", { text: "Wake up", at: when.at.toISOString() }) : { calls: [], reply: "What time should I wake you?" };
  }
  if ((m = /^(?:set|start|create)?\s*(?:a |an )?timer\b(.*)$/i.exec(s))) {
    const when = parseWhen(m[1], now) ?? parseWhen(`for ${m[1]}`, now); // "timer 10 minutes"
    return when ? call("add_reminder", { text: "Timer finished", at: when.at.toISOString() }) : { calls: [], reply: "For how long?" };
  }
  if (/^(?:what are|what's|show|list|read|tell me)(?: me)?(?: my| the)? (?:reminders|timers)\b|^(?:my )?reminders$|^do i have (?:any )?(?:reminders|timers)\b|^(?:any|do i have any) (?:reminders|timers)\b/i.test(s)) return call("list_reminders", {});
  if (/^(?:cancel|delete|clear|remove|erase)(?: all)?(?: my| the)? (?:reminders|timers)\b/i.test(s)) return call("clear_reminders", {});

  // time
  if (/^(?:what(?:'s| is)?(?: the)? time|what time is it|time please|what(?:'s| is)?(?: the)? (?:date|day)(?: today)?|what day is it)\b/i.test(s)) return call("tell_time", {});

  // screenshots
  if (/\b(?:screenshot|screen shot|screen capture)\b|\bcapture (?:my |the )?screen\b/i.test(s)) return call("screenshot", { mode: /window/i.test(s) ? "window" : "screen" });

  // documents
  if ((m = new RegExp(`^(?:copy|save|put|send|export|turn|convert)\\s+(?:this|the current|the open|that)\\s+(?:page|website|web page|article|tab|site)\\s+(?:to|into|in|as)\\s+(?:a\\s+|an\\s+)?(${FORMAT_WORDS})\\b`, "i").exec(s)))
    return call("page_to_document", { format: toFormat(m[1]) });
  if ((m = new RegExp(`^(?:copy|save|put|paste|send|export)\\s+(?:my\\s+|the\\s+)?clipboard\\s+(?:to|into|in|as)\\s+(?:a\\s+|an\\s+)?(${FORMAT_WORDS})\\b|^paste\\s+(?:this|it|that)\\s+(?:to|into|in)\\s+(?:a\\s+|an\\s+)?(${FORMAT_WORDS})\\b`, "i").exec(s)))
    return call("clipboard_to_document", { format: toFormat(m[1] ?? m[2]) });
  if ((m = new RegExp(`^(?:create|make|start|write|new|open (?:a |an )?(?:new|blank))\\s+(?:me\\s+)?(?:a\\s+|an\\s+|new\\s+)*(${FORMAT_WORDS})\\b(?:\\s+(?:document|doc|file|sheet))?(?:\\s+(?:called|named|titled|with the title)\\s+(.+))?$`, "i").exec(s))) {
    const title = (m[2] ?? "").trim();
    return call("create_document", { format: toFormat(m[1]), title: title ? title.charAt(0).toUpperCase() + title.slice(1) : "Untitled", content: "" });
  }

  // typing and keys
  if ((m = /^(?:type|write out|dictate)\s+(.+)$/i.exec(s))) return call("type_text", { text: m[1] });
  if ((m = /^(?:press|hit|push)\s+(.+)$/i.exec(s))) {
    const keys = m[1].toLowerCase().replace(/\bcommand\b/g, "cmd").replace(/\bcontrol\b/g, "ctrl").replace(/\boption\b/g, "alt").replace(/\breturn\b/g, "enter").replace(/\bescape key\b/g, "escape").replace(/\s*(?:\+|and)\s*|\s+/g, "+");
    return call("press_keys", { keys });
  }

  // quit
  if ((m = /^(?:quit|close|exit|kill|shut down|shut|turn off|stop)\s+(?:the\s+)?(.+?)(?:\s+app)?$/i.exec(s))) return call("quit_app", { name: m[1] });

  // search
  if ((m = /^(?:search|look up|google|find)\s+(youtube|google|wikipedia|amazon|maps)\s+for\s+(.+)$/i.exec(s))) return call("web_search", { query: m[2], site: m[1].toLowerCase() });
  if ((m = /^(?:search|look up|google|find|play)\s+(?:the web |online |the internet )?(?:for |about )?(.+?)\s+on\s+(youtube|google|wikipedia|amazon|maps)$/i.exec(s))) return call("web_search", { query: m[1], site: m[2].toLowerCase() });
  if ((m = /^(?:search|look up|google|find)\s+(?:the web |online |the internet )?(?:for |about )?(.+)$/i.exec(s))) return call("web_search", { query: m[1] });

  // open
  if ((m = /^(?:open|launch|start|go to|take me to|show me|bring up|fire up|pull up|switch to)\s+(?:the\s+)?(.+?)(?:\s+(?:app|website|site|page))?$/i.exec(s))) {
    const t = m[1].trim();
    const key = t.toLowerCase();
    if (SITES[key]) return call("open_url", { url: SITES[key] });
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)) return call("open_url", { url: `https://${t}` });
    if (/^[\w .+'-]{1,40}$/.test(t)) return call("open_app", { name: t });
  }

  // play on youtube without "search"
  if ((m = /^play\s+(.+?)$/i.exec(l))) return call("web_search", { query: m[1], site: "youtube" });

  return null;
}

/** A sentence that asks for information, used to search the web when no language model is available. */
export function looksLikeQuestion(input: string): string | null {
  const s = clean(input);
  const m = /^(?:what is|what's|what are|who is|who was|who are|where is|when did|when was|how tall is|how old is|how many|how much|why is|why do|tell me about|define|explain)\s+(.+)$/i.exec(s);
  return m ? s : null;
}
