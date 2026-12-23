import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export type Reminder = { id: string; text: string; at: string; fired: boolean };

/** Reminders saved in one small JSON file, so they survive a restart. Pass no path to keep them in memory. */
export class ReminderStore {
  private items: Reminder[] = [];
  constructor(private path?: string) {
    if (path) {
      try { this.items = JSON.parse(readFileSync(path, "utf8")); } catch { this.items = []; }
    }
  }
  private save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.items, null, 2));
    renameSync(tmp, this.path);
  }
  add(text: string, at: Date): Reminder {
    const r = { id: randomUUID().slice(0, 8), text: text.slice(0, 300), at: at.toISOString(), fired: false };
    this.items.push(r);
    this.save();
    return r;
  }
  /** Upcoming reminders, soonest first. */
  upcoming(): Reminder[] {
    return this.items.filter((r) => !r.fired).sort((a, b) => a.at.localeCompare(b.at));
  }
  /** Marks reminders whose time has come as fired and returns them. Call this every few seconds. */
  due(now: Date): Reminder[] {
    const hit = this.items.filter((r) => !r.fired && new Date(r.at) <= now);
    if (hit.length) { hit.forEach((r) => (r.fired = true)); this.save(); }
    return hit;
  }
  clear(): number {
    const n = this.upcoming().length;
    this.items = this.items.filter((r) => r.fired);
    this.save();
    return n;
  }
}
