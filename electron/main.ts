import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, session, Tray } from "electron";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Agent } from "../src/core/agent";
import { MacPlatform } from "../src/platform/mac";
import { FakePlatform, type Platform } from "../src/platform/types";
import { createApi, loadToken } from "../src/server/api";

/**
 * The desktop shell. It owns one Agent (the brain), shows the window, and forwards spoken reminders to the page.
 * Run `npm run app`. Set RIZZY_DRY=1 to try it without Rizzy touching your computer.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const home = process.env.RIZZY_HOME ?? join(homedir(), ".rizzy");
const dry = process.env.RIZZY_DRY === "1" || process.platform !== "darwin";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;

/** Spoken output goes to the page, which has the voice and moves the robot's mouth. */
class ShellPlatform implements Platform {
  constructor(private inner: Platform) {}
  openApp = (n: string) => this.inner.openApp(n);
  quitApp = (n: string) => this.inner.quitApp(n);
  openUrl = (u: string) => this.inner.openUrl(u);
  openFile = (p: string) => this.inner.openFile(p);
  screenshot = (p: string, m: "screen" | "window") => this.inner.screenshot(p, m);
  typeText = (t: string) => this.inner.typeText(t);
  pressKeys = (k: string) => this.inner.pressKeys(k);
  notify = (a: string, b: string) => this.inner.notify(a, b);
  readClipboard = () => this.inner.readClipboard();
  currentPage = () => this.inner.currentPage();
  async speak(text: string) { show(); win?.webContents.send("rizzy:speak", text); }
}

const inner: Platform = dry ? new FakePlatform() : new MacPlatform({ officeApp: process.env.RIZZY_OFFICE_APP });
const agent = new Agent({ platform: new ShellPlatform(inner), home, env: process.env });

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 760, minHeight: 520,
    backgroundColor: "#060a13", title: "Rizzy",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: true },
  });
  // The page may only talk to this app. Open nothing else inside it.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  const dev = process.env.RIZZY_DEV_URL;
  if (dev) void win.loadURL(dev); else void win.loadFile(join(here, "..", "renderer", "index.html"));
  win.on("closed", () => { win = null; });
}

app.whenReady().then(async () => {
  // Only the microphone is allowed, and only for our own page.
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "media"));
  ipcMain.handle("rizzy:ask", async (_e, text: unknown) => agent.handle(String(text ?? "").slice(0, 2000), "user"));
  createWindow();

  // Same local API as `npm run serve`, so Siri and the Claude connector work while the app is open.
  try {
    const api = createApi(agent, { token: loadToken(join(home, "token")), port: Number(process.env.RIZZY_PORT ?? 4747) });
    await api.listen();
  } catch (e) { console.error("Local API not started:", e instanceof Error ? e.message : e); }

  setInterval(() => { agent.tick().catch(() => {}); }, 5000);

  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setTitle("Rizzy");
  tray.setToolTip("Rizzy");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Rizzy", click: show },
    { label: "Talk", click: () => { show(); win?.webContents.send("rizzy:toggle-listen"); } },
    { type: "separator" },
    { role: "quit" },
  ]));
  tray.on("click", show);

  const ok = globalShortcut.register("CommandOrControl+Shift+Space", () => { show(); win?.webContents.send("rizzy:toggle-listen"); });
  if (!ok) console.error("Could not register Cmd+Shift+Space (another app uses it).");
});

app.on("activate", () => { if (!win) createWindow(); else show(); });
app.on("window-all-closed", () => { /* stay in the menu bar so reminders still fire */ });
app.on("will-quit", () => globalShortcut.unregisterAll());
