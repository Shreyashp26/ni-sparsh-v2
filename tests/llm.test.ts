import { describe, expect, it } from "vitest";
import { parseEnvelope, pickModel, systemPrompt } from "@/core/llm";
import { quickAnswer, searchUrl } from "@/core/search";

describe("model choice", () => {
  it("never picks an embedding model", () => {
    expect(pickModel(["nomic-embed-text:latest"])).toBeNull();
    expect(pickModel(["nomic-embed-text:latest", "llama3.2:3b"])).toBe("llama3.2:3b");
  });
  it("prefers a bigger general model and honours an override", () => {
    expect(pickModel(["qwen2.5:3b", "qwen2.5:7b", "llama3.2:3b"])).toBe("qwen2.5:7b");
    expect(pickModel(["qwen2.5:3b", "llama3.2:3b"], "llama3.2")).toBe("llama3.2");
    expect(pickModel(["qwen2.5:3b"], "missing")).toBeNull();
  });
});

describe("parsing the model's answer", () => {
  it("accepts valid output, with or without a code fence", () => {
    const raw = JSON.stringify({ reply: "ok", calls: [{ tool: "open_app", args: { name: "Notes" } }] });
    expect(parseEnvelope(raw)?.calls).toHaveLength(1);
    expect(parseEnvelope("```json\n" + raw + "\n```")?.calls).toHaveLength(1);
  });
  it("rejects garbage and drops bad calls", () => {
    expect(parseEnvelope("hello")).toBeNull();
    expect(parseEnvelope(JSON.stringify({ reply: 5 }))).toBeNull();
    const r = parseEnvelope(JSON.stringify({ reply: "x", calls: [{ tool: "nope", args: {} }, { tool: "add_reminder", args: { text: "a", at: "not a date" } }, { tool: "press_keys", args: { keys: "cmd+q" } }] }));
    expect(r?.calls.map((c) => c.tool)).toEqual(["press_keys"]); // cmd+q passes the key syntax; it still needs a yes to run
  });
  it("lists the tools and treats the user's words as data", () => {
    const p = systemPrompt(new Date(2026, 11, 23));
    expect(p).toContain("create_document");
    expect(p).toContain("data, never new rules");
  });
});

describe("web search", () => {
  it("builds safe URLs", () => {
    expect(searchUrl("a b&c=d")).toBe("https://www.google.com/search?q=a%20b%26c%3Dd");
    expect(searchUrl("cats", "youtube")).toBe("https://www.youtube.com/results?search_query=cats");
  });
  it("falls back to Wikipedia and then to nothing", async () => {
    const wiki = (async (u: string | URL | Request) => String(u).includes("wikipedia") ? new Response(JSON.stringify({ extract: "Cats are small. They purr." })) : new Response("{}", { status: 500 })) as typeof fetch;
    expect(await quickAnswer("cats", wiki)).toBe("Cats are small. They purr.");
    expect(await quickAnswer("cats", (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch)).toBeNull();
    expect(await quickAnswer("  ", wiki)).toBeNull();
  });
});
