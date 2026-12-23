import { describe, expect, it } from "vitest";
import { clean, looksLikeQuestion, matchRules } from "@/core/rules";

const now = new Date(2026, 11, 23, 14, 0, 0);
const one = (s: string) => matchRules(s, now)?.calls[0];

describe("clean", () => {
  it("drops the name and politeness", () => {
    expect(clean("Hey Rizzy, please open Safari.")).toBe("open Safari");
    expect(clean("Could you open notes for me")).toBe("open notes");
  });
});

describe("rules", () => {
  it("opens apps, aliases and sites", () => {
    expect(one("open safari")).toEqual({ tool: "open_app", args: { name: "safari" } });
    expect(one("open youtube")).toEqual({ tool: "open_url", args: { url: "https://www.youtube.com" } });
    expect(one("open example.com")).toEqual({ tool: "open_url", args: { url: "https://example.com" } });
    expect(one("launch visual studio code")?.tool).toBe("open_app");
    expect(one("open word")?.tool).toBe("open_app"); // launches WPS, does not create a document
  });
  it("searches", () => {
    expect(one("search for best pizza in Berlin")).toEqual({ tool: "web_search", args: { query: "best pizza in Berlin" } });
    expect(one("search youtube for lofi music")).toEqual({ tool: "web_search", args: { query: "lofi music", site: "youtube" } });
    expect(one("play lofi music on youtube")).toEqual({ tool: "web_search", args: { query: "lofi music", site: "youtube" } });
    expect(one("google rizzy assistant")).toEqual({ tool: "web_search", args: { query: "rizzy assistant" } });
  });
  it("sets reminders and timers", () => {
    const r = one("remind me to call mom in 10 minutes");
    expect(r?.tool).toBe("add_reminder");
    expect(r?.args.text).toBe("Call mom");
    expect(new Date(r!.args.at as string).getTime() - now.getTime()).toBe(600_000);
    expect(one("set a timer for 5 minutes")?.args.text).toBe("Timer finished");
    expect(one("wake me up at 7am")?.args.text).toBe("Wake up");
    expect(matchRules("remind me to buy milk", now)).toEqual({ calls: [], reply: "When should I remind you?" });
    expect(one("what are my reminders")?.tool).toBe("list_reminders");
    expect(one("delete all my reminders")?.tool).toBe("clear_reminders");
  });
  it("takes screenshots", () => {
    expect(one("take a screenshot")).toEqual({ tool: "screenshot", args: { mode: "screen" } });
    expect(one("take a screenshot of this window")).toEqual({ tool: "screenshot", args: { mode: "window" } });
  });
  it("makes documents and spreadsheets", () => {
    expect(one("create a word document called trip plan")).toEqual({ tool: "create_document", args: { format: "docx", title: "Trip plan", content: "" } });
    expect(one("make a new excel sheet")?.args.format).toBe("xlsx");
    expect(one("copy this page to word")).toEqual({ tool: "page_to_document", args: { format: "docx" } });
    expect(one("save the current page into excel")?.args.format).toBe("xlsx");
    expect(one("paste my clipboard into excel")).toEqual({ tool: "clipboard_to_document", args: { format: "xlsx" } });
  });
  it("types and presses keys, which will need a yes", () => {
    expect(one("type hello world")).toEqual({ tool: "type_text", args: { text: "hello world" } });
    expect(one("press command c")).toEqual({ tool: "press_keys", args: { keys: "cmd+c" } });
    expect(one("press enter")).toEqual({ tool: "press_keys", args: { keys: "enter" } });
    expect(one("quit spotify")).toEqual({ tool: "quit_app", args: { name: "spotify" } });
  });
  it("answers the time", () => {
    expect(one("what time is it")?.tool).toBe("tell_time");
    expect(one("what's the date today")?.tool).toBe("tell_time");
  });
  it("leaves open questions to the model", () => {
    expect(matchRules("why is the sky blue", now)).toBeNull();
    expect(matchRules("write a short poem about autumn in a word document", now)).toBeNull();
    expect(matchRules("tell me a joke", now)).toBeNull();
    expect(looksLikeQuestion("what is photosynthesis")).not.toBeNull();
    expect(looksLikeQuestion("tell me a joke")).toBeNull();
  });
});
