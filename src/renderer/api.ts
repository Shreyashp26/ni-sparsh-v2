export type Reply = { say: string; source: "rules" | "ollama" | "gemini" | "system"; pending?: { id: string; summary: string }; ran: string[] };

/** What the desktop shell (Electron) offers to the page. In a plain browser the demo endpoints are used instead. */
export type Bridge = {
  ask: (text: string) => Promise<Reply>;
  onSpeak?: (cb: (text: string) => void) => () => void;
  onToggleListen?: (cb: () => void) => () => void;
  platform: string;
};

declare global { interface Window { rizzy?: Bridge } }

async function post(path: string, body: unknown): Promise<Reply> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Rizzy answered ${r.status}`);
  return r.json();
}

export const isDesktop = () => typeof window !== "undefined" && !!window.rizzy;

export function ask(text: string): Promise<Reply> {
  return window.rizzy ? window.rizzy.ask(text) : post("/demo/ask", { text });
}

/** In the browser demo there is no clock in the background, so the page asks for due reminders. */
export async function pollDemoReminders(): Promise<string[]> {
  try { const r = await fetch("/demo/tick"); return r.ok ? ((await r.json()) as { say: string[] }).say : []; } catch { return []; }
}
