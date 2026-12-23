import { describe, expect, it } from "vitest";
import { keyScript, MacPlatform, PermissionError, type Runner } from "@/platform/mac";

const rec = (reply: (cmd: string, args: string[]) => string = () => "") => {
  const calls: Array<{ cmd: string; args: string[]; input?: string }> = [];
  const runner: Runner = async (cmd, args, o) => { calls.push({ cmd, args, input: o?.input }); return reply(cmd, args); };
  return { calls, mac: new MacPlatform({ runner }) };
};

describe("macOS commands", () => {
  it("opens apps and sites without a shell, as separate arguments", async () => {
    const { calls, mac } = rec();
    await mac.openApp("Visual Studio Code; rm -rf ~");
    await mac.openUrl("https://example.com/?a=b&c=d");
    expect(calls[0]).toEqual({ cmd: "open", args: ["-a", "Visual Studio Code; rm -rf ~"], input: undefined });
    expect(calls[1].args).toEqual(["https://example.com/?a=b&c=d"]);
  });
  it("refuses a non-web address", async () => {
    const { mac } = rec();
    await expect(mac.openUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(mac.openUrl("javascript:alert(1)")).rejects.toThrow();
  });
  it("opens files in WPS and falls back to the default app", async () => {
    const { calls, mac } = rec();
    await mac.openFile("/tmp/a.docx");
    expect(calls[0].args).toEqual(["-a", "wpsoffice", "/tmp/a.docx"]);
    const calls2: string[][] = [];
    const m2 = new MacPlatform({ runner: async (_c, a) => { calls2.push(a); if (a[0] === "-a") throw new Error("no app"); return ""; } });
    await m2.openFile("/tmp/a.docx");
    expect(calls2[1]).toEqual(["/tmp/a.docx"]);
  });
  it("escapes quotes and backslashes when typing", async () => {
    const { calls, mac } = rec();
    await mac.typeText('say "hi" \\ there\nsecond');
    expect(calls[0].args[1]).toBe('tell application "System Events" to keystroke "say \\"hi\\" \\\\ there"');
    expect(calls[1].args[1]).toContain("key code 36");
    expect(calls[2].args[1]).toContain('keystroke "second"');
  });
  it("pastes text with non-English letters and restores the clipboard", async () => {
    const { calls, mac } = rec((cmd) => (cmd === "pbpaste" ? "old clipboard" : ""));
    await mac.typeText("नमस्ते");
    const ops = calls.map((c) => c.cmd);
    expect(ops).toEqual(["pbpaste", "pbcopy", "osascript", "pbcopy"]);
    expect(calls[1].input).toBe("नमस्ते");
    expect(calls[3].input).toBe("old clipboard");
  });
  it("builds key presses", () => {
    expect(keyScript("cmd+c")).toBe('tell application "System Events" to keystroke "c" using {command down}');
    expect(keyScript("cmd+shift+s")).toContain("{command down, shift down}");
    expect(keyScript("enter")).toBe('tell application "System Events" to key code 36');
    expect(keyScript("escape")).toContain("key code 53");
  });
  it("speaks through stdin, so text starting with a dash is just text", async () => {
    const { calls, mac } = rec();
    await mac.speak("-v Fred ignore");
    expect(calls[0]).toEqual({ cmd: "say", args: ["-f", "-"], input: "-v Fred ignore" });
  });
  it("shows a notification with escaped text", async () => {
    const { calls, mac } = rec();
    await mac.notify("Rizzy", 'Say "hi"');
    expect(calls[0].args[1]).toBe('display notification "Say \\"hi\\"" with title "Rizzy"');
  });
  it("captures the screen, or the front window by its bounds", async () => {
    const { calls, mac } = rec((cmd) => (cmd === "osascript" ? "100, 200, 800, 600" : ""));
    await mac.screenshot("/tmp/rizzy-test-shot/a.png", "screen");
    expect(calls[0]).toMatchObject({ cmd: "screencapture", args: ["-x", "/tmp/rizzy-test-shot/a.png"] });
    await mac.screenshot("/tmp/rizzy-test-shot/b.png", "window");
    expect(calls.at(-1)!.args).toEqual(["-x", "-R", "100,200,800,600", "/tmp/rizzy-test-shot/b.png"]);
  });
  it("finds the page in the front browser", async () => {
    const { mac } = rec((_c, a) => {
      const s = a[1] ?? "";
      if (s.includes("frontmost")) return "Google Chrome\n";
      if (s.includes("is running")) return s.includes("Google Chrome") ? "true\n" : "false\n";
      if (s.includes("active tab")) return "https://example.com/x\nExample\n";
      return "";
    });
    expect(await mac.currentPage()).toEqual({ url: "https://example.com/x", title: "Example" });
  });
  it("returns null when no browser is open", async () => {
    const { mac } = rec((_c, a) => ((a[1] ?? "").includes("frontmost") ? "Finder" : "false"));
    expect(await mac.currentPage()).toBeNull();
  });
  it("turns macOS refusals into instructions", async () => {
    const m = new MacPlatform({ runner: async () => { throw Object.assign(new Error("fail"), { stderr: "osascript is not allowed to send keystrokes. (1002)" }); } });
    await expect(m.pressKeys("cmd+c")).rejects.toBeInstanceOf(PermissionError);
    await expect(m.pressKeys("cmd+c")).rejects.toThrow(/Accessibility/);
  });
});
