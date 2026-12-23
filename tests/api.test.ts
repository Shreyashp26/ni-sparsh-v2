import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApi, loadToken } from "@/server/api";
import { start } from "@/server/main";
import type { FakePlatform } from "@/platform/types";

let closers: Array<() => void> = [];
afterEach(() => { closers.forEach((c) => c()); closers = []; });

async function boot() {
  const home = mkdtempSync(join(tmpdir(), "rizzy-api-"));
  const s = await start({ dry: true, port: 0, home });
  closers.push(s.close);
  const base = `http://127.0.0.1:${s.port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}, token: string | null = s.token) =>
    fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });
  return { s, base, post, plat: s.platform as FakePlatform };
}

describe("token file", () => {
  it("is created once, private, and reused", () => {
    const p = join(mkdtempSync(join(tmpdir(), "rizzy-tok-")), "token");
    const t = loadToken(p);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(loadToken(p)).toBe(t);
    expect(readFileSync(p, "utf8").trim()).toBe(t);
  });
});

describe("local API", () => {
  it("answers commands for the user", async () => {
    const { post, plat } = await boot();
    const r = await (await post("/ask", { text: "open notes" })).json();
    expect(r.say).toBe("Opening notes.");
    expect(plat.calls[0]).toEqual({ op: "openApp", args: ["Notes"] });
  });
  it("requires the token", async () => {
    const { post, base } = await boot();
    expect((await post("/ask", { text: "open notes" }, {}, null)).status).toBe(401);
    expect((await post("/ask", { text: "open notes" }, {}, "x".repeat(64))).status).toBe(401);
    expect((await fetch(base + "/status")).status).toBe(401);
  });
  it("refuses browser requests and strange Host headers", async () => {
    const { post, s } = await boot();
    expect((await post("/ask", { text: "open notes" }, { origin: "https://evil.example" })).status).toBe(403);
    // A page on another site that was re-pointed at 127.0.0.1 would still send its own Host.
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: s.port, path: "/status", headers: { host: "evil.example", authorization: `Bearer ${s.token}` } }, (res) => resolve(res.statusCode ?? 0));
      req.on("error", reject); req.end();
    });
    expect(status).toBe(403);
  });
  it("rejects non-JSON, bad JSON, big bodies and unknown paths", async () => {
    const { s, base } = await boot();
    const h = { authorization: `Bearer ${s.token}` };
    expect((await fetch(base + "/ask", { method: "POST", headers: { ...h, "content-type": "text/plain" }, body: "open notes" })).status).toBe(415);
    expect((await fetch(base + "/ask", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: "{oops" })).status).toBe(400);
    expect((await fetch(base + "/ask", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(2000) }) })).status).toBe(400);
    const big = await fetch(base + "/ask", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ text: "a", pad: "p".repeat(40_000) }) }).then((r) => r.status).catch(() => 413);
    expect([413]).toContain(big);
    expect((await fetch(base + "/nope", { headers: h })).status).toBe(404);
  });
  it("lets another program ask but never say yes for the user", async () => {
    const { post, plat } = await boot();
    const asked = await (await post("/tool", { tool: "type_text", args: { text: "hello" } }, { "x-rizzy-channel": "mcp" })).json();
    expect(asked.pending).toBeTruthy();
    // The connector tries to approve its own request:
    await post("/ask", { text: "yes" }, { "x-rizzy-channel": "mcp" });
    expect(plat.calls.filter((c) => c.op === "typeText")).toEqual([]);
    // The user approves it:
    const done = await (await post("/ask", { text: "yes" })).json();
    expect(done.say).toBe("Typed.");
    expect(plat.calls.filter((c) => c.op === "typeText")).toHaveLength(1);
  });
  it("runs a harmless tool for another program straight away", async () => {
    const { post, plat } = await boot();
    const r = await (await post("/tool", { tool: "open_url", args: { url: "https://example.com" } }, { "x-rizzy-channel": "mcp" })).json();
    expect(r.ran).toEqual(["open_url"]);
    expect(plat.calls[0].op).toBe("openUrl");
  });
  it("reports status", async () => {
    const { s, base } = await boot();
    const j = await (await fetch(base + "/status", { headers: { authorization: `Bearer ${s.token}` } })).json();
    expect(j.name).toBe("rizzy");
    expect(j.tools.find((t: { name: string }) => t.name === "type_text").risk).toBe("confirm");
  });
});

describe("createApi", () => {
  it("only listens on the loopback address", async () => {
    const { Agent } = await import("@/core/agent");
    const { FakePlatform } = await import("@/platform/types");
    const api = createApi(new Agent({ platform: new FakePlatform(), ephemeral: true, noLlm: true }), { token: "t".repeat(64) });
    await api.listen();
    closers.push(() => api.server.close());
    expect(api.server.address()).toMatchObject({ address: "127.0.0.1" });
  });
});
