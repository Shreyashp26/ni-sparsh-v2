import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import type { Platform } from "../platform/types";
import { DEFAULT_OUT_DIR } from "./docs";
import { PermissionError } from "../platform/mac";
import { planWithLlm, type LlmEnv, type Turn } from "./llm";
import { ReminderStore, type Reminder } from "./reminders";
import { looksLikeQuestion, matchRules, type Plan } from "./rules";
import { toolByName, type ToolCall, type ToolContext } from "./tools";

/** `user` is the person (voice, the app, Siri). `mcp` is another program, such as an MCP client: it can never say yes for the user. */
export type Channel = "user" | "mcp";
export type Source = "rules" | "ollama" | "gemini" | "system";
export type Reply = {
  say: string;
  source: Source;
  /** Set when Rizzy is waiting for a yes or no before it changes something. */
  pending?: { id: string; summary: string };
  /** Tools that actually ran. */
  ran: string[];
};

export type AgentOptions = {
  platform: Platform;
  /** Folder for Rizzy's own data (reminders, audit log). */
  home?: string;
  outDir?: string;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  env?: LlmEnv;
  /** Turn the language model off (rules only). */
  noLlm?: boolean;
  /** Keep everything in memory (tests, demo). */
  ephemeral?: boolean;
};

const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|go on|confirm|confirmed|please do|proceed|affirmative)\b/i;
const NO = /^(?:no|nope|nah|cancel|stop|don't|do not|never mind|nevermind|abort|negative)\b/i;
const PENDING_TTL_MS = 60_000;

type Pending = { id: string; calls: ToolCall[]; summary: string; expires: number };

export class Agent {
  readonly reminders: ReminderStore;
  private pending: Pending | null = null;
  private history: Turn[] = [];
  private ctx: ToolContext;
  private home: string;
  private opts: AgentOptions;

  constructor(opts: AgentOptions) {
    this.opts = opts;
    this.home = opts.home ?? join(homedir(), ".rizzy");
    this.reminders = new ReminderStore(opts.ephemeral ? undefined : join(this.home, "reminders.json"));
    this.ctx = {
      platform: opts.platform,
      reminders: this.reminders,
      now: opts.now ?? (() => new Date()),
      outDir: opts.outDir ?? DEFAULT_OUT_DIR,
      fetchImpl: opts.fetchImpl ?? fetch,
    };
  }

  private audit(entry: Record<string, unknown>) {
    if (this.opts.ephemeral) return;
    try {
      const p = join(this.home, "log.jsonl");
      mkdirSync(dirname(p), { recursive: true });
      appendFileSync(p, JSON.stringify({ ts: this.ctx.now().toISOString(), ...entry }) + "\n");
    } catch { /* logging must never break a command */ }
  }

  /** Typed text can be private, so the log keeps only its length. */
  private redact(c: ToolCall): ToolCall {
    if (c.tool === "type_text" && typeof c.args.text === "string") return { tool: c.tool, args: { text: `[${c.args.text.length} characters]` } };
    return c;
  }

  async handle(input: string, channel: Channel = "user"): Promise<Reply> {
    const text = input.trim().slice(0, 1000);
    if (!text) return { say: "I did not catch that.", source: "system", ran: [] };
    const now = this.ctx.now();

    // A pending question gets first look at the answer.
    if (this.pending && channel === "user") {
      const p = this.pending;
      this.pending = null;
      if (now.getTime() > p.expires) { /* too old: treat this as a new command */ }
      else if (YES.test(text)) return this.remember(text, await this.execute(p.calls, true, "rules"));
      else if (NO.test(text)) return this.remember(text, { say: "Okay, I won't do that.", source: "system", ran: [] });
    }

    let plan: Plan | null = matchRules(text, now);
    let source: Source = "rules";
    if (!plan && !this.opts.noLlm) {
      const llm = await planWithLlm(text, this.history, now, this.opts.env ?? (process.env as LlmEnv), this.ctx.fetchImpl);
      if (llm) { plan = { calls: llm.calls, reply: llm.reply }; source = llm.source; }
    }
    if (!plan) {
      const q = looksLikeQuestion(text);
      if (q) plan = { calls: [{ tool: "web_search", args: { query: q.replace(/^(?:what is|what's|who is|who was|tell me about)\s+/i, "") } }] };
      else return this.remember(text, { say: "I did not understand that. I can open apps and sites, search the web, set reminders, take screenshots, and write documents. For other questions I need a local model, such as Ollama.", source: "system", ran: [] });
    }
    if (!plan.calls.length) return this.remember(text, { say: plan.reply || "Okay.", source, ran: [] });
    return this.remember(text, await this.execute(plan.calls, false, source, plan.reply));
  }

  /** Runs one named tool for another program (the MCP connector). Risky tools wait for the user's yes. */
  async runTool(name: string, args: Record<string, unknown>): Promise<Reply> {
    const r = await this.execute([{ tool: name, args }], false, "system");
    this.audit({ via: "mcp", tool: name, pending: r.pending?.summary, ran: r.ran });
    return r;
  }

  private remember(user: string, r: Reply): Reply {
    this.history.push({ role: "user", text: user }, { role: "assistant", text: r.say });
    this.history = this.history.slice(-12);
    this.audit({ user: user.length > 200 ? `${user.slice(0, 200)}...` : user, source: r.source, ran: r.ran, pending: r.pending?.summary });
    return r;
  }

  private async execute(calls: ToolCall[], approved: boolean, source: Source, llmReply?: string): Promise<Reply> {
    const said: string[] = [];
    const ran: string[] = [];
    for (let i = 0; i < calls.length; i++) {
      const c = calls[i];
      const tool = toolByName(c.tool);
      if (!tool) { said.push("I do not know how to do that."); continue; }
      const parsed = tool.args.safeParse(c.args);
      if (!parsed.success) { said.push("I did not get the details right for that."); continue; }
      if (tool.risk === "confirm" && !approved) {
        const rest = calls.slice(i);
        const summary = rest.map((r) => toolByName(r.tool)?.describe(toolByName(r.tool)!.args.parse(r.args)) ?? r.tool).join(", then ");
        this.pending = { id: randomUUID().slice(0, 8), calls: rest, summary, expires: this.ctx.now().getTime() + PENDING_TTL_MS };
        this.audit({ asked: rest.map((r) => this.redact(r)) });
        return { say: `${said.length ? said.join(" ") + " " : ""}I am about to ${summary}. Should I go ahead?`, source, pending: { id: this.pending.id, summary }, ran };
      }
      try {
        const r = await tool.run(parsed.data, this.ctx);
        this.audit({ run: this.redact({ tool: c.tool, args: c.args }), ok: r.ok });
        ran.push(c.tool);
        said.push(r.say);
        if (!r.ok) break;
      } catch (e) {
        if (process.env.RIZZY_DEBUG) console.error(e);
        said.push(e instanceof PermissionError ? e.message : "Something went wrong while doing that.");
        this.audit({ run: this.redact(c), error: e instanceof Error ? e.message : String(e) });
        break;
      }
    }
    // The tools' own sentences are accurate. The model's wording is used only when no tool spoke.
    return { say: said.join(" ") || llmReply || "Done.", source, ran };
  }

  /** Call every few seconds. Speaks and notifies for reminders that are due. */
  async tick(): Promise<Reminder[]> {
    const due = this.reminders.due(this.ctx.now());
    for (const r of due) {
      const msg = r.text === "Timer finished" ? "Your timer is done." : `Reminder: ${r.text}`;
      await this.ctx.platform.notify("Rizzy", msg).catch(() => {});
      await this.ctx.platform.speak(msg).catch(() => {});
    }
    return due;
  }
}
