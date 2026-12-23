import { join } from "node:path";
import { z } from "zod";
import type { Platform } from "../platform/types";
import { DEFAULT_OUT_DIR, htmlToText, textToRows, uniquePath, writeDocx, writeXlsx } from "./docs";
import { describeWhen } from "./time";
import { quickAnswer, searchUrl } from "./search";
import type { ReminderStore } from "./reminders";

export type Risk = "safe" | "confirm";
export type ToolCall = { tool: string; args: Record<string, unknown> };
export type ToolResult = { ok: boolean; say: string };
export type ToolContext = {
  platform: Platform;
  reminders: ReminderStore;
  now: () => Date;
  outDir: string;
  fetchImpl: typeof fetch;
};

export type ToolDef<A extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  /** "confirm" tools change things, so Rizzy asks first. */
  risk: Risk;
  args: A;
  describe: (a: z.infer<A>) => string;
  run: (a: z.infer<A>, ctx: ToolContext) => Promise<ToolResult>;
};

const def = <A extends z.ZodType>(t: ToolDef<A>) => t as unknown as ToolDef;

const fmt = z.enum(["docx", "xlsx"]);
const kind = (f: "docx" | "xlsx") => (f === "docx" ? "document" : "spreadsheet");

/** Names to open with `open -a`. Anything else is passed through as spoken. */
export const APP_ALIASES: Record<string, string> = {
  word: "wpsoffice", wps: "wpsoffice", "wps office": "wpsoffice", "wps writer": "wpsoffice", excel: "wpsoffice", "wps spreadsheet": "wpsoffice",
  chrome: "Google Chrome", "google chrome": "Google Chrome", safari: "Safari", firefox: "Firefox", edge: "Microsoft Edge",
  code: "Visual Studio Code", vscode: "Visual Studio Code", "vs code": "Visual Studio Code", "visual studio code": "Visual Studio Code",
  terminal: "Terminal", finder: "Finder", notes: "Notes", calendar: "Calendar", mail: "Mail", messages: "Messages", music: "Music",
  spotify: "Spotify", slack: "Slack", zoom: "zoom.us", settings: "System Settings", "system settings": "System Settings", calculator: "Calculator",
  whatsapp: "WhatsApp", preview: "Preview", photos: "Photos", "activity monitor": "Activity Monitor",
};

export const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com", gmail: "https://mail.google.com", google: "https://www.google.com", github: "https://github.com",
  maps: "https://www.google.com/maps", "google maps": "https://www.google.com/maps", "google calendar": "https://calendar.google.com",
  "whatsapp web": "https://web.whatsapp.com", netflix: "https://www.netflix.com", linkedin: "https://www.linkedin.com", wikipedia: "https://www.wikipedia.org",
  "google drive": "https://drive.google.com", notion: "https://www.notion.so", chatgpt: "https://chatgpt.com", claude: "https://claude.ai",
};

export function resolveApp(name: string): string {
  const k = name.trim().toLowerCase();
  return APP_ALIASES[k] ?? name.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}

const KEYS = /^(?:(?:cmd|ctrl|alt|shift)\+)*(?:[a-z0-9]|enter|tab|escape|space|up|down|left|right)$/;

export const TOOLS: ToolDef[] = [
  def({
    name: "open_app",
    description: "Open an application on the Mac, for example Safari, Notes, WPS Office or Visual Studio Code.",
    risk: "safe",
    args: z.object({ name: z.string().min(1).max(60) }),
    describe: (a) => `open ${a.name}`,
    run: async (a, c) => { await c.platform.openApp(resolveApp(a.name)); return { ok: true, say: `Opening ${a.name}.` }; },
  }),
  def({
    name: "quit_app",
    description: "Quit an application that is running.",
    risk: "confirm",
    args: z.object({ name: z.string().min(1).max(60) }),
    describe: (a) => `quit ${a.name}`,
    run: async (a, c) => { await c.platform.quitApp(resolveApp(a.name)); return { ok: true, say: `Quit ${a.name}.` }; },
  }),
  def({
    name: "open_url",
    description: "Open a web page in the browser. Only http and https addresses.",
    risk: "safe",
    args: z.object({ url: z.string().max(500).refine((u) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(u), "must be an http(s) address") }),
    describe: (a) => `open ${a.url}`,
    run: async (a, c) => { await c.platform.openUrl(a.url); return { ok: true, say: "Opening it in your browser." }; },
  }),
  def({
    name: "web_search",
    description: "Search the web. Opens the results in the browser and reads a short answer when there is one. site may be google, youtube, wikipedia, maps or amazon.",
    risk: "safe",
    args: z.object({ query: z.string().min(1).max(300), site: z.enum(["google", "youtube", "wikipedia", "maps", "amazon"]).optional() }),
    describe: (a) => `search for ${a.query}`,
    run: async (a, c) => {
      const site = a.site ?? "google";
      await c.platform.openUrl(searchUrl(a.query, site));
      const ans = site === "google" || site === "wikipedia" ? await quickAnswer(a.query, c.fetchImpl) : null;
      return { ok: true, say: ans ? `${ans} I also opened the search results.` : `Here are the ${site} results for ${a.query}.` };
    },
  }),
  def({
    name: "add_reminder",
    description: "Set a reminder or timer. `at` is the local date and time as an ISO 8601 string.",
    risk: "safe",
    args: z.object({ text: z.string().min(1).max(300), at: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "must be a date and time") }),
    describe: (a) => `remind you ${a.text}`,
    run: async (a, c) => {
      const at = new Date(a.at);
      if (at.getTime() <= c.now().getTime() - 1000) return { ok: false, say: "That time has already passed. When should I remind you?" };
      c.reminders.add(a.text, at);
      return { ok: true, say: `Okay, I will remind you ${a.text === "Timer finished" ? "when the timer ends" : `to ${a.text.charAt(0).toLowerCase() + a.text.slice(1)}`} ${describeWhen(at, c.now())}.` };
    },
  }),
  def({
    name: "list_reminders",
    description: "Read out the upcoming reminders.",
    risk: "safe",
    args: z.object({}),
    describe: () => "read your reminders",
    run: async (_a, c) => {
      const up = c.reminders.upcoming();
      if (!up.length) return { ok: true, say: "You have no reminders." };
      const now = c.now();
      return { ok: true, say: `You have ${up.length} reminder${up.length > 1 ? "s" : ""}. ${up.slice(0, 5).map((r) => `${r.text}, ${describeWhen(new Date(r.at), now)}`).join(". ")}.` };
    },
  }),
  def({
    name: "clear_reminders",
    description: "Delete all upcoming reminders.",
    risk: "confirm",
    args: z.object({}),
    describe: () => "delete all your reminders",
    run: async (_a, c) => ({ ok: true, say: `Deleted ${c.reminders.clear()} reminders.` }),
  }),
  def({
    name: "screenshot",
    description: "Take a screenshot of the whole screen or of the front window and save it in the Rizzy folder.",
    risk: "safe",
    args: z.object({ mode: z.enum(["screen", "window"]).default("screen") }),
    describe: (a) => `take a screenshot of the ${a.mode}`,
    run: async (a, c) => {
      const stamp = c.now().toISOString().replace(/[:T]/g, "-").slice(0, 19);
      const path = join(c.outDir, "Screenshots", `Screenshot ${stamp}.png`);
      await c.platform.screenshot(path, a.mode);
      return { ok: true, say: "Screenshot saved in your Rizzy folder." };
    },
  }),
  def({
    name: "type_text",
    description: "Type text into the app that is in front, as if typed on the keyboard.",
    risk: "confirm",
    args: z.object({ text: z.string().min(1).max(2000) }),
    describe: (a) => `type "${a.text.length > 60 ? a.text.slice(0, 57) + "..." : a.text}" into the front app`,
    run: async (a, c) => { await c.platform.typeText(a.text); return { ok: true, say: "Typed." }; },
  }),
  def({
    name: "press_keys",
    description: "Press a key or shortcut, for example enter, tab, escape, cmd+c, cmd+v, cmd+s.",
    risk: "confirm",
    args: z.object({ keys: z.string().max(30).transform((s) => s.toLowerCase().replace(/\s+/g, "")).refine((s) => KEYS.test(s), "unsupported key") }),
    describe: (a) => `press ${a.keys}`,
    run: async (a, c) => { await c.platform.pressKeys(a.keys); return { ok: true, say: "Done." }; },
  }),
  def({
    name: "create_document",
    description: "Create a WPS/Word document (docx) or a spreadsheet (xlsx) in the Rizzy folder and open it. For xlsx, content is one row per line with cells separated by commas or tabs.",
    risk: "safe",
    args: z.object({ format: fmt, title: z.string().min(1).max(80), content: z.string().max(20000).default("") }),
    describe: (a) => `create a ${kind(a.format)} called ${a.title}`,
    run: async (a, c) => {
      const path = uniquePath(c.outDir, a.title, a.format);
      if (a.format === "docx") await writeDocx(path, a.title, a.content);
      else await writeXlsx(path, a.title, textToRows(a.content));
      await c.platform.openFile(path);
      return { ok: true, say: `Created the ${kind(a.format)} ${a.title} and opened it.` };
    },
  }),
  def({
    name: "page_to_document",
    description: "Copy the text of the web page that is open in the browser into a new document or spreadsheet.",
    risk: "safe",
    args: z.object({ format: fmt.default("docx") }),
    describe: (a) => `copy the open web page into a ${kind(a.format)}`,
    run: async (a, c) => {
      const page = await c.platform.currentPage();
      if (!page || !/^https?:\/\//i.test(page.url)) return { ok: false, say: "I can't see an open web page in your browser." };
      const res = await c.fetchImpl(page.url, { signal: AbortSignal.timeout(10_000), headers: { "user-agent": "Mozilla/5.0 Rizzy", accept: "text/html" } });
      if (!res.ok) return { ok: false, say: `The page would not load for me (error ${res.status}).` };
      const { title, text } = htmlToText((await res.text()).slice(0, 2_000_000));
      if (!text) return { ok: false, say: "I could not find any readable text on that page." };
      const name = page.title || title || "Web page";
      const path = uniquePath(c.outDir, name, a.format);
      if (a.format === "docx") await writeDocx(path, name, `${page.url}\n${text.slice(0, 50_000)}`);
      else await writeXlsx(path, name, text.slice(0, 50_000).split("\n").map((l) => [l]));
      await c.platform.openFile(path);
      return { ok: true, say: `Copied the page ${name} into a ${kind(a.format)} and opened it.` };
    },
  }),
  def({
    name: "clipboard_to_document",
    description: "Put whatever is on the clipboard into a new document or spreadsheet.",
    risk: "safe",
    args: z.object({ format: fmt.default("docx") }),
    describe: (a) => `put your clipboard into a ${kind(a.format)}`,
    run: async (a, c) => {
      const text = (await c.platform.readClipboard()).trim();
      if (!text) return { ok: false, say: "Your clipboard is empty." };
      const name = a.format === "docx" ? "Clipboard notes" : "Clipboard data";
      const path = uniquePath(c.outDir, name, a.format);
      if (a.format === "docx") await writeDocx(path, name, text.slice(0, 50_000));
      else await writeXlsx(path, name, textToRows(text.slice(0, 50_000)));
      await c.platform.openFile(path);
      return { ok: true, say: `Put your clipboard into a ${kind(a.format)} and opened it.` };
    },
  }),
  def({
    name: "tell_time",
    description: "Say the current time and date.",
    risk: "safe",
    args: z.object({}),
    describe: () => "tell the time",
    run: async (_a, c) => {
      const n = c.now();
      return { ok: true, say: `It is ${n.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} on ${n.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.` };
    },
  }),
];

export const toolByName = (n: string) => TOOLS.find((t) => t.name === n);

export const DEFAULT_OUT = DEFAULT_OUT_DIR;
