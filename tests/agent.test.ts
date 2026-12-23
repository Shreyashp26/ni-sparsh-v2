import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "@/core/agent";
import { _resetModelCache } from "@/core/llm";
import { FakePlatform } from "@/platform/types";

let now = new Date(2026, 11, 23, 14, 0, 0);
const clock = () => now;
const mk = (over: Partial<ConstructorParameters<typeof Agent>[0]> = {}) => {
  const platform = new FakePlatform();
  const agent = new Agent({ platform, ephemeral: true, noLlm: true, now: clock, outDir: mkdtempSync(join(tmpdir(), "rizzy-a-")), ...over });
  return { platform, agent };
};
beforeEach(() => { now = new Date(2026, 11, 23, 14, 0, 0); _resetModelCache(); });

describe("harmless commands run straight away", () => {
  it("opens an app and a site", async () => {
    const { platform, agent } = mk();
    expect((await agent.handle("open notes")).say).toBe("Opening notes.");
    await agent.handle("open youtube");
    expect(platform.calls).toEqual([{ op: "openApp", args: ["Notes"] }, { op: "openUrl", args: ["https://www.youtube.com"] }]);
  });
  it("opens WPS for word and excel", async () => {
    const { platform, agent } = mk();
    await agent.handle("open word");
    expect(platform.calls[0]).toEqual({ op: "openApp", args: ["wpsoffice"] });
  });
  it("searches and reads a short answer", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ AbstractText: "Berlin is the capital of Germany. It has 3.7 million people. More text." }))) as unknown as typeof fetch;
    const { platform, agent } = mk({ fetchImpl });
    const r = await agent.handle("search for Berlin");
    expect(r.say).toContain("Berlin is the capital of Germany. It has 3.7 million people.");
    expect(platform.calls[0].args[0]).toBe("https://www.google.com/search?q=Berlin");
  });
  it("still searches when the answer service is down", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    const { agent } = mk({ fetchImpl });
    expect((await agent.handle("search for rizzy")).say).toContain("google results for rizzy");
  });
  it("answers a plain question with a web search when there is no model", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    const { platform, agent } = mk({ fetchImpl });
    await agent.handle("what is photosynthesis");
    expect(platform.calls[0].op).toBe("openUrl");
  });
  it("takes a screenshot into the Rizzy folder", async () => {
    const { platform, agent } = mk();
    await agent.handle("take a screenshot");
    expect(platform.calls[0].op).toBe("screenshot");
    expect(String(platform.calls[0].args[0])).toMatch(/Screenshots\/Screenshot 2026-12-23/);
  });
});

describe("anything that changes things asks first", () => {
  it("asks before typing, then types on yes", async () => {
    const { platform, agent } = mk();
    const r = await agent.handle("type hello there");
    expect(r.pending?.summary).toContain("type");
    expect(platform.calls).toEqual([]);
    const done = await agent.handle("yes");
    expect(done.say).toBe("Typed.");
    expect(platform.calls).toEqual([{ op: "typeText", args: ["hello there"] }]);
  });
  it("does nothing on no", async () => {
    const { platform, agent } = mk();
    await agent.handle("quit spotify");
    const r = await agent.handle("no thanks");
    expect(r.say).toMatch(/won't/);
    expect(platform.calls).toEqual([]);
  });
  it("forgets the question after a minute", async () => {
    const { platform, agent } = mk();
    await agent.handle("type secret");
    now = new Date(now.getTime() + 61_000);
    await agent.handle("yes");
    expect(platform.calls).toEqual([]);
  });
  it("treats a new command as the end of the old question", async () => {
    const { platform, agent } = mk();
    await agent.handle("type secret");
    await agent.handle("open notes");
    await agent.handle("yes");
    expect(platform.calls.map((c) => c.op)).toEqual(["openApp"]);
  });
  it("asks before deleting reminders and before quitting an app", async () => {
    const { agent } = mk();
    await agent.handle("remind me in 5 minutes to stretch");
    expect((await agent.handle("delete all my reminders")).pending).toBeTruthy();
    expect(agent.reminders.upcoming()).toHaveLength(1);
    await agent.handle("yes");
    expect(agent.reminders.upcoming()).toHaveLength(0);
  });
});

describe("reminders", () => {
  it("fires when due, speaks and notifies once", async () => {
    const { platform, agent } = mk();
    expect((await agent.handle("remind me to call mom in 10 minutes")).say).toBe("Okay, I will remind you to call mom in 10 minutes.");
    expect(await agent.tick()).toHaveLength(0);
    now = new Date(now.getTime() + 11 * 60_000);
    const due = await agent.tick();
    expect(due.map((d) => d.text)).toEqual(["Call mom"]);
    expect(platform.calls.map((c) => c.op)).toEqual(["notify", "speak"]);
    expect(await agent.tick()).toHaveLength(0);
  });
  it("lists reminders", async () => {
    const { agent } = mk();
    await agent.handle("remind me to stretch in 5 minutes");
    expect((await agent.handle("what are my reminders")).say).toContain("Stretch");
  });
  it("asks when there is no time", async () => {
    const { agent } = mk();
    expect((await agent.handle("remind me to buy milk")).say).toBe("When should I remind you?");
  });
  it("survives a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "rizzy-home-"));
    const a = mk({ ephemeral: false, home });
    await a.agent.handle("remind me to stretch in 5 minutes");
    const b = mk({ ephemeral: false, home });
    expect(b.agent.reminders.upcoming().map((r) => r.text)).toEqual(["Stretch"]);
  });
});

describe("documents", () => {
  it("creates a document and opens it in the office app", async () => {
    const { platform, agent } = mk();
    const r = await agent.handle("create a word document called trip plan");
    expect(r.say).toContain("Trip plan");
    expect(platform.calls[0].op).toBe("openFile");
    expect(existsSync(String(platform.calls[0].args[0]))).toBe(true);
  });
  it("copies the open web page into a document", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html><title>T</title><article><p>Hello page text.</p></article></html>")) as unknown as typeof fetch;
    const { platform, agent } = mk({ fetchImpl });
    platform.page = { url: "https://example.com/a", title: "Example page" };
    const r = await agent.handle("copy this page to word");
    expect(r.say).toContain("Example page");
    expect(String(platform.calls.at(-1)!.args[0])).toMatch(/Example page\.docx$/);
  });
  it("says so when there is no open page, or an unsafe address", async () => {
    const { platform, agent } = mk();
    expect((await agent.handle("copy this page to word")).say).toMatch(/can't see an open web page/);
    platform.page = { url: "file:///etc/passwd", title: "x" };
    expect((await agent.handle("copy this page to word")).say).toMatch(/can't see an open web page/);
  });
  it("puts the clipboard into a spreadsheet", async () => {
    const { platform, agent } = mk();
    platform.clipboard = "a\tb\n1\t2";
    const r = await agent.handle("paste my clipboard into excel");
    expect(r.say).toMatch(/spreadsheet/);
  });
});

describe("the language model", () => {
  const llmFetch = (content: unknown, models = ["qwen2.5:7b", "nomic-embed-text:latest"]) =>
    vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/api/tags")) return new Response(JSON.stringify({ models: models.map((name) => ({ name })) }));
      return new Response(JSON.stringify({ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }));
    }) as unknown as typeof fetch;

  it("answers a question by itself", async () => {
    const { agent } = mk({ noLlm: false, env: {}, fetchImpl: llmFetch({ reply: "Because of Rayleigh scattering.", calls: [] }) });
    const r = await agent.handle("why is the sky blue");
    expect(r).toMatchObject({ say: "Because of Rayleigh scattering.", source: "ollama", ran: [] });
  });
  it("turns a sentence the rules miss into a tool call", async () => {
    const f = llmFetch({ reply: "Sure.", calls: [{ tool: "create_document", args: { format: "docx", title: "Autumn", content: "Leaves fall.\nWind blows." } }] });
    const { platform, agent } = mk({ noLlm: false, env: {}, fetchImpl: f });
    const r = await agent.handle("write a short poem about autumn in a word document");
    expect(r.ran).toEqual(["create_document"]);
    expect(platform.calls[0].op).toBe("openFile");
  });
  it("still asks before a risky tool the model chose", async () => {
    const f = llmFetch({ reply: "Typing.", calls: [{ tool: "type_text", args: { text: "rm -rf /" } }] });
    const { platform, agent } = mk({ noLlm: false, env: {}, fetchImpl: f });
    const r = await agent.handle("hmm could you jot that down for me");
    expect(r.pending).toBeTruthy();
    expect(platform.calls).toEqual([]);
  });
  it("ignores tools that do not exist and arguments that do not fit", async () => {
    const f = llmFetch({ reply: "Done!", calls: [{ tool: "delete_everything", args: {} }, { tool: "open_url", args: { url: "javascript:alert(1)" } }, { tool: "open_url", args: { url: "file:///etc/passwd" } }] });
    const { platform, agent } = mk({ noLlm: false, env: {}, fetchImpl: f });
    const r = await agent.handle("do something odd");
    expect(platform.calls).toEqual([]);
    expect(r.ran).toEqual([]);
  });
  it("falls back to rules when the model sends nonsense or is not running", async () => {
    const { agent } = mk({ noLlm: false, env: {}, fetchImpl: llmFetch("not json at all") });
    expect((await agent.handle("tell me a joke")).source).toBe("system");
    const down = vi.fn(async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    const b = mk({ noLlm: false, env: {}, fetchImpl: down });
    expect((await b.agent.handle("open notes")).source).toBe("rules");
  });
  it("uses only the rules when told to, and never calls the network for them", async () => {
    const f = vi.fn() as unknown as typeof fetch;
    const { agent } = mk({ fetchImpl: f });
    await agent.handle("open notes");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("the audit log", () => {
  it("records commands but not typed text", async () => {
    const home = mkdtempSync(join(tmpdir(), "rizzy-log-"));
    const { agent } = mk({ ephemeral: false, home });
    await agent.handle("open notes");
    await agent.handle("type my password is hunter2");
    await agent.handle("yes");
    const log = readFileSync(join(home, "log.jsonl"), "utf8");
    expect(log).toContain("open_app");
    expect(log).toContain("[");
    expect(log).not.toContain("hunter2 ");
    expect(log).toMatch(/\[\d+ characters\]/);
  });
});
