/** Everything Rizzy can do to the computer goes through this interface, so the brain can be tested without a Mac. */
export interface Platform {
  openApp(name: string): Promise<void>;
  /** Quits an app politely (it can still ask to save). */
  quitApp(name: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  /** Opens a file with the office app (WPS by default) or the system default. */
  openFile(path: string): Promise<void>;
  screenshot(path: string, mode: "screen" | "window"): Promise<void>;
  typeText(text: string): Promise<void>;
  pressKeys(keys: string): Promise<void>;
  speak(text: string): Promise<void>;
  notify(title: string, body: string): Promise<void>;
  readClipboard(): Promise<string>;
  /** The page in front in the browser, or null if there is none. */
  currentPage(): Promise<{ url: string; title: string } | null>;
}

/** Records what would have happened. Used by tests, the CLI dry run and the demo. */
export class FakePlatform implements Platform {
  calls: Array<{ op: string; args: unknown[] }> = [];
  clipboard = "";
  page: { url: string; title: string } | null = null;
  private rec(op: string, ...args: unknown[]) { this.calls.push({ op, args }); }
  async openApp(n: string) { this.rec("openApp", n); }
  async quitApp(n: string) { this.rec("quitApp", n); }
  async openUrl(u: string) { this.rec("openUrl", u); }
  async openFile(p: string) { this.rec("openFile", p); }
  async screenshot(p: string, m: "screen" | "window") { this.rec("screenshot", p, m); }
  async typeText(t: string) { this.rec("typeText", t); }
  async pressKeys(k: string) { this.rec("pressKeys", k); }
  async speak(t: string) { this.rec("speak", t); }
  async notify(a: string, b: string) { this.rec("notify", a, b); }
  async readClipboard() { this.rec("readClipboard"); return this.clipboard; }
  async currentPage() { this.rec("currentPage"); return this.page; }
}
