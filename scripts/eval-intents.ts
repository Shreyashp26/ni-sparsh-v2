import { readFileSync } from "node:fs";
import { matchRules } from "../src/core/rules";

type Case = { say: string; tool: string | null; args?: Record<string, string> };
const now = new Date(2026, 11, 23, 14, 0, 0);

// Scores only the offline rules (no language model). `null` means "the rules should leave this to the model".
function score(file: string) {
  const cases: Case[] = JSON.parse(readFileSync(file, "utf8"));
  let tool = 0, args = 0, withArgs = 0;
  for (const c of cases) {
    const got = matchRules(c.say, now)?.calls[0];
    const ok = (got?.tool ?? null) === c.tool;
    if (ok) tool++; else console.log(`  x ${JSON.stringify(c.say)} -> ${got?.tool ?? "null"} (wanted ${c.tool})`);
    if (c.args) {
      withArgs++;
      const match = Object.entries(c.args).every(([k, v]) => String(got?.args[k] ?? "").toLowerCase() === v.toLowerCase());
      if (ok && match) args++;
      else if (ok) console.log(`  ~ ${JSON.stringify(c.say)} arguments ${JSON.stringify(got?.args)} (wanted ${JSON.stringify(c.args)})`);
    }
  }
  const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(1)}%`;
  console.log(`${file}: right tool ${pct(tool, cases.length)} (${tool}/${cases.length}), right arguments ${pct(args, withArgs)} (${args}/${withArgs})`);
}
for (const f of ["eval/dev.json", "eval/holdout.json"]) { try { score(f); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; } }
