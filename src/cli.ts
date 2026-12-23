import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent } from "./core/agent";
import { FakePlatform } from "./platform/types";

// A dry run: shows what Rizzy would do, without touching your computer. Documents go to a temp folder.
//   npm run ask -- "remind me in 10 minutes to stretch"
const args = process.argv.slice(2).filter((a) => a !== "--yes");
const yes = process.argv.includes("--yes");
const text = args.join(" ");
if (!text) { console.error('Usage: npm run ask -- "open safari" [--yes]'); process.exit(1); }

const platform = new FakePlatform();
const agent = new Agent({ platform, ephemeral: true, outDir: mkdtempSync(join(tmpdir(), "rizzy-")) });

(async () => {
  let r = await agent.handle(text);
  console.log(`Rizzy (${r.source}): ${r.say}`);
  if (r.pending && yes) { r = await agent.handle("yes"); console.log(`Rizzy: ${r.say}`); }
  for (const c of platform.calls) console.log(`  would: ${c.op} ${JSON.stringify(c.args)}`);
})();
