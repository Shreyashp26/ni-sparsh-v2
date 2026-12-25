import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { Reply } from "../core/agent";
import { TOOLS } from "../core/tools";

/** How the connector reaches the running Rizzy app. Replaceable in tests. */
export interface RizzyClient {
  ask(text: string): Promise<Reply>;
  tool(name: string, args: Record<string, unknown>): Promise<Reply>;
}

export function httpClient(port: number, token: string): RizzyClient {
  const post = async (path: string, body: unknown): Promise<Reply> => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-rizzy-channel": "mcp" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Rizzy answered ${res.status}`);
    return (await res.json()) as Reply;
  };
  return { ask: (text) => post("/ask", { text }), tool: (tool, args) => post("/tool", { tool, args }) };
}

const textOf = (r: Reply) => ({
  content: [{ type: "text" as const, text: r.pending ? `${r.say}\n\nThis needs the user's approval. Ask them to say yes to Rizzy (voice or the app). You cannot approve it.` : r.say }],
});

/**
 * Lets any MCP-capable desktop assistant use Rizzy. `rizzy_ask` takes a plain sentence; the other tools are Rizzy's own,
 * one by one. Tools that change things stay waiting until the user says yes to Rizzy: this connector cannot say yes.
 */
export function createMcpServer(client: RizzyClient): McpServer {
  const server = new McpServer({ name: "rizzy", version: "0.1.0" });
  server.registerTool("rizzy_ask", {
    description: "Give Rizzy a command or question in plain English, as the user would speak it. Rizzy runs it on the user's Mac. Anything that changes things waits for the user's yes.",
    inputSchema: { text: z.string().min(1).max(1000) },
  }, async ({ text }) => textOf(await client.ask(text)));
  for (const t of TOOLS) {
    const shape = (t.args as unknown as { shape?: z.ZodRawShape }).shape ?? {};
    server.registerTool(`rizzy_${t.name}`, {
      description: `${t.description}${t.risk === "confirm" ? " Waits for the user's approval in Rizzy before running." : ""}`,
      inputSchema: shape,
    }, async (args: Record<string, unknown>) => textOf(await client.tool(t.name, args)));
  }
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const home = process.env.RIZZY_HOME ?? join(homedir(), ".rizzy");
  const token = readFileSync(join(home, "token"), "utf8").trim();
  const server = createMcpServer(httpClient(Number(process.env.RIZZY_PORT ?? 4747), token));
  await server.connect(new StdioServerTransport());
}
