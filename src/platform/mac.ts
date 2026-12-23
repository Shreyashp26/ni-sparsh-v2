import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Platform } from "./types";

/** Runs a program. No shell is ever involved, so spoken text can never become a command. */
export type Runner = (cmd: string, args: string[], opts?: { input?: string }) => Promise<string>;

export const run: Runner = (cmd, args, opts) =>
  new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout: 20_000, maxBuffer: 4_000_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr: String(stderr) }));
      else resolve(String(stdout));
    });
    if (opts?.input !== undefined) child.stdin?.end(opts.input);
  });

/** Thrown when macOS refuses (Accessibility, Screen Recording, Automation). The message tells the user what to switch on. */
export class PermissionError extends Error {}

const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const MODS: Record<string, string> = { cmd: "command down", ctrl: "control down", alt: "option down", shift: "shift down" };
const KEY_CODES: Record<string, number> = { enter: 36, tab: 48, escape: 53, space: 49, left: 123, right: 124, down: 125, up: 126 };
const BROWSERS = ["Safari", "Google Chrome", "Microsoft Edge", "Brave Browser", "Arc"];

export function keyScript(keys: string): string {
  const parts = keys.toLowerCase().split("+");
  const key = parts.pop()!;
  const mods = parts.map((m) => MODS[m]).filter(Boolean);
  const using = mods.length ? ` using {${mods.join(", ")}}` : "";
  return key in KEY_CODES ? `tell application "System Events" to key code ${KEY_CODES[key]}${using}` : `tell application "System Events" to keystroke ${q(key)}${using}`;
}

export function pageScript(app: string): string {
  return /Safari/.test(app)
    ? `tell application ${q(app)} to return (URL of front document) & "\\n" & (name of front document)`
    : `tell application ${q(app)} to return (URL of active tab of front window) & "\\n" & (title of active tab of front window)`;
}

export class MacPlatform implements Platform {
  constructor(private opts: { runner?: Runner; officeApp?: string; voice?: string } = {}) {}
  private get r(): Runner { return this.opts.runner ?? run; }
  private osa = (script: string) => this.r("osascript", ["-e", script]).catch(translate);

  async openApp(name: string) { await this.r("open", ["-a", name]); }
  async quitApp(name: string) { await this.osa(`tell application ${q(name)} to quit`); }
  async openUrl(url: string) {
    if (!/^https?:\/\//i.test(url)) throw new Error("only http and https addresses");
    await this.r("open", [url]);
  }
  async openFile(path: string) {
    const app = this.opts.officeApp ?? "wpsoffice";
    try { await this.r("open", ["-a", app, path]); } catch { await this.r("open", [path]); }
  }
  async screenshot(path: string, mode: "screen" | "window") {
    mkdirSync(dirname(path), { recursive: true });
    if (mode === "screen") { await this.r("screencapture", ["-x", path]).catch(translate); return; }
    const out = await this.osa(`tell application "System Events" to tell (first process whose frontmost is true) to get {position, size} of front window`);
    const n = out.replace(/[^\d,-]/g, "").split(",").map(Number);
    if (n.length !== 4 || n.some(Number.isNaN)) throw new Error("could not find the front window");
    await this.r("screencapture", ["-x", "-R", n.join(","), path]).catch(translate);
  }
  async typeText(text: string) {
    if (/[^\x20-\x7e\n]/.test(text)) {
      // Non-English letters: paste, then put the old clipboard back.
      const old = await this.r("pbpaste", []).catch(() => "");
      await this.r("pbcopy", [], { input: text });
      await this.osa(keyScript("cmd+v"));
      await new Promise((r) => setTimeout(r, 300));
      await this.r("pbcopy", [], { input: old });
      return;
    }
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]) await this.osa(`tell application "System Events" to keystroke ${q(lines[i])}`);
      if (i < lines.length - 1) await this.osa(keyScript("enter"));
    }
  }
  async pressKeys(keys: string) { await this.osa(keyScript(keys)); }
  async speak(text: string) {
    const args = this.opts.voice ? ["-v", this.opts.voice, "-f", "-"] : ["-f", "-"];
    await this.r("say", args, { input: text });
  }
  async notify(title: string, body: string) { await this.osa(`display notification ${q(body)} with title ${q(title)}`); }
  async readClipboard() { return this.r("pbpaste", []); }
  async currentPage() {
    const front = (await this.osa(`tell application "System Events" to get name of first process whose frontmost is true`)).trim();
    const order = BROWSERS.includes(front) ? [front, ...BROWSERS.filter((b) => b !== front)] : BROWSERS;
    for (const app of order) {
      try {
        if ((await this.osa(`application ${q(app)} is running`)).trim() !== "true") continue;
        const [url, title] = (await this.osa(pageScript(app))).trim().split("\n");
        if (url) return { url, title: title ?? "" };
      } catch { /* try the next browser */ }
    }
    return null;
  }
}

function translate(e: unknown): never {
  const s = String((e as { stderr?: string }).stderr ?? e);
  if (/not allowed to send keystrokes|not allowed assistive|-1719|-25211/.test(s)) throw new PermissionError("macOS blocked that. Open System Settings, Privacy and Security, Accessibility, and switch on the app you started Rizzy from. It is listed as Electron (or Terminal if you used npm run serve). Then quit and reopen it.");
  if (/-1743|not authorized to send Apple events|-600/.test(s)) throw new PermissionError("macOS blocked that. Open System Settings, Privacy and Security, Automation, and allow Electron (or Terminal) to control that app.");
  if (/could not create image|screen recording|cannot run/i.test(s)) throw new PermissionError("macOS blocked the screenshot. Open System Settings, Privacy and Security, Screen Recording, and switch on the app you started Rizzy from. It is listed as Electron (or Terminal if you used npm run ask or serve). Then quit and reopen it.");
  throw e instanceof Error ? e : new Error(s);
}
