import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, type RizzyClient } from "@/mcp/server";
import type { Reply } from "@/core/agent";

const reply = (over: Partial<Reply> = {}): Reply => ({ say: "ok", source: "rules", ran: [], ...over });

async function connect(client: RizzyClient) {
  const server = createMcpServer(client);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const c = new Client({ name: "test", version: "1" });
  await c.connect(b);
  return c;
}

describe("MCP connector", () => {
  it("lists rizzy_ask and one tool per Rizzy tool, with the right input", async () => {
    const c = await connect({ ask: async () => reply(), tool: async () => reply() });
    const { tools } = await c.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("rizzy_ask");
    expect(names).toContain("rizzy_create_document");
    expect(names).toContain("rizzy_add_reminder");
    expect(tools.find((t) => t.name === "rizzy_type_text")!.description).toMatch(/approval/);
  });
  it("sends plain sentences and tool calls to Rizzy", async () => {
    const seen: unknown[] = [];
    const c = await connect({
      ask: async (t) => { seen.push(["ask", t]); return reply({ say: "Opening notes." }); },
      tool: async (n, a) => { seen.push(["tool", n, a]); return reply({ say: "Done." }); },
    });
    const a = await c.callTool({ name: "rizzy_ask", arguments: { text: "open notes" } });
    expect((a.content as Array<{ text: string }>)[0].text).toBe("Opening notes.");
    await c.callTool({ name: "rizzy_open_url", arguments: { url: "https://example.com" } });
    expect(seen).toEqual([["ask", "open notes"], ["tool", "open_url", { url: "https://example.com" }]]);
  });
  it("tells the client it cannot approve things", async () => {
    const c = await connect({ ask: async () => reply(), tool: async () => reply({ say: "I am about to type hi.", pending: { id: "1", summary: "type hi" } }) });
    const r = await c.callTool({ name: "rizzy_type_text", arguments: { text: "hi" } });
    expect((r.content as Array<{ text: string }>)[0].text).toMatch(/cannot approve it/);
  });
});
