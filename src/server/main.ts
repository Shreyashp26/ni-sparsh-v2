import { homedir, platform } from "node:os";
import { join } from "node:path";
import { Agent } from "../core/agent";
import { MacPlatform } from "../platform/mac";
import { FakePlatform, type Platform } from "../platform/types";
import { createApi, loadToken } from "./api";

/**
 * Starts Rizzy's local service: the brain, the reminder clock and the API on 127.0.0.1.
 *   npm run serve            real Mac control
 *   RIZZY_DRY=1 npm run serve   nothing touches your computer (demo and tests)
 */
export async function start(opts: { dry?: boolean; port?: number; home?: string } = {}) {
  const home = opts.home ?? process.env.RIZZY_HOME ?? join(homedir(), ".rizzy");
  const dry = opts.dry ?? (process.env.RIZZY_DRY === "1" || platform() !== "darwin");
  const plat: Platform = dry ? new FakePlatform() : new MacPlatform({ officeApp: process.env.RIZZY_OFFICE_APP, voice: process.env.RIZZY_VOICE });
  const agent = new Agent({ platform: plat, home, env: process.env });
  const token = loadToken(join(home, "token"));
  const api = createApi(agent, { token, port: opts.port ?? Number(process.env.RIZZY_PORT ?? 4747) });
  const port = await api.listen();
  const timer = setInterval(() => { agent.tick().catch(() => {}); }, 5000);
  timer.unref();
  return { agent, port, token, platform: plat, dry, close: () => { clearInterval(timer); api.server.close(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start().then((s) => {
    console.log(`Rizzy is listening on http://127.0.0.1:${s.port} ${s.dry ? "(dry run: nothing touches your computer)" : ""}`);
    console.log(`Token file: ${join(process.env.RIZZY_HOME ?? join(homedir(), ".rizzy"), "token")}`);
  });
}
