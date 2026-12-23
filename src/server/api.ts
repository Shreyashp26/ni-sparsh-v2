import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname } from "node:path";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { Agent, Channel } from "../core/agent";
import { TOOLS } from "../core/tools";

/** A secret that only programs running as you can read. Every request must carry it. */
export function loadToken(path: string): string {
  if (existsSync(path)) { const t = readFileSync(path, "utf8").trim(); if (t.length >= 32) return t; }
  mkdirSync(dirname(path), { recursive: true });
  const t = randomBytes(32).toString("hex");
  writeFileSync(path, t + "\n", { mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* best effort on non-posix */ }
  return t;
}

const MAX_BODY = 16_384;
const askBody = z.object({ text: z.string().min(1).max(1000) });
const toolBody = z.object({ tool: z.string().max(60), args: z.record(z.string(), z.unknown()).default({}) });

type Hooks = {
  /** Called whenever the assistant changes state, so the face can react. */
  onState?: (s: "thinking" | "idle") => void;
  onReply?: (text: string, say: string) => void;
};

/**
 * A small HTTP server on the loopback address only. Used by the Rizzy app, the Siri shortcut and the Claude connector.
 * It rejects: wrong or missing token, a Host header that is not this machine (DNS rebinding), any browser Origin
 * (so a web page cannot talk to it), non-JSON bodies and large bodies.
 */
export function createApi(agent: Agent, opts: { token: string; port?: number; hooks?: Hooks }): { server: Server; listen: () => Promise<number> } {
  const tokenBuf = Buffer.from(opts.token);
  const send = (res: ServerResponse, code: number, body: unknown) => {
    const s = JSON.stringify(body);
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(s);
  };
  const authed = (req: IncomingMessage) => {
    const h = req.headers.authorization ?? "";
    const given = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
    return given.length === tokenBuf.length && timingSafeEqual(given, tokenBuf);
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let n = 0; const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => { n += c.length; if (n > MAX_BODY) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });

  const server = createServer(async (req, res) => {
    try {
      const addr = server.address() as AddressInfo | null;
      const host = (req.headers.host ?? "").toLowerCase();
      const okHost = addr ? [`127.0.0.1:${addr.port}`, `localhost:${addr.port}`, `[::1]:${addr.port}`].includes(host) : false;
      if (!okHost) return send(res, 403, { error: "bad host" });
      if (req.headers.origin) return send(res, 403, { error: "browser requests are not allowed" });
      if (!authed(req)) return send(res, 401, { error: "missing or wrong token" });
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && url.pathname === "/status") {
        return send(res, 200, { name: "rizzy", tools: TOOLS.map((t) => ({ name: t.name, risk: t.risk })), reminders: agent.reminders.upcoming().length });
      }
      if (req.method === "POST" && (url.pathname === "/ask" || url.pathname === "/tool")) {
        if (!/^application\/json/i.test(req.headers["content-type"] ?? "")) return send(res, 415, { error: "send JSON" });
        // Who is calling decides whether they may say yes for the user. Only the app and Siri are the user.
        const channel: Channel = req.headers["x-rizzy-channel"] === "mcp" ? "mcp" : "user";
        let json: unknown;
        try { json = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: "bad JSON" }); }
        if (url.pathname === "/ask") {
          const b = askBody.safeParse(json);
          if (!b.success) return send(res, 400, { error: "text must be 1 to 1000 characters" });
          opts.hooks?.onState?.("thinking");
          const r = await agent.handle(b.data.text, channel);
          opts.hooks?.onState?.("idle");
          opts.hooks?.onReply?.(b.data.text, r.say);
          return send(res, 200, r);
        }
        const b = toolBody.safeParse(json);
        if (!b.success) return send(res, 400, { error: "need tool and args" });
        const r = await agent.runTool(b.data.tool, b.data.args);
        opts.hooks?.onReply?.(`(${b.data.tool})`, r.say);
        return send(res, 200, r);
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      if (e instanceof Error && e.message === "too large") return send(res, 413, { error: "too large" });
      return send(res, 500, { error: "something went wrong" });
    }
  });
  return {
    server,
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(opts.port ?? 0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    }),
  };
}
