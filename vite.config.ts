import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Browser demo only: a dry-run Rizzy behind /demo/ask, so the page works without the desktop shell.
 * Nothing touches the computer: the platform is a fake one.
 */
function demoBackend(): Plugin {
  return {
    name: "rizzy-demo-backend",
    apply: "serve",
    async configureServer(server) {
      const { Agent } = await server.ssrLoadModule(fileURLToPath(new URL("./src/core/agent.ts", import.meta.url)));
      const { FakePlatform } = await server.ssrLoadModule(fileURLToPath(new URL("./src/platform/types.ts", import.meta.url)));
      const platform = new FakePlatform();
      const spoken: string[] = [];
      platform.speak = async (t: string) => { spoken.push(t); };
      const agent = new Agent({ platform, home: mkdtempSync(join(tmpdir(), "rizzy-demo-")), outDir: mkdtempSync(join(tmpdir(), "rizzy-docs-")), noLlm: process.env.RIZZY_DEMO_LLM !== "1", env: process.env });
      const readBody = (req: import("node:http").IncomingMessage) => new Promise<string>((res, rej) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > 16_000) rej(new Error("too big")); }); req.on("end", () => res(b)); });
      server.middlewares.use("/demo/ask", async (req, res) => {
        if (req.method !== "POST") { res.statusCode = 405; return res.end(); }
        try {
          const { text } = JSON.parse(await readBody(req)) as { text?: string };
          const reply = await agent.handle(String(text ?? "").slice(0, 2000));
          res.setHeader("content-type", "application/json"); res.end(JSON.stringify(reply));
        } catch { res.statusCode = 400; res.end("{}"); }
      });
      server.middlewares.use("/demo/tick", async (_req, res) => {
        await agent.tick();
        const say = spoken.splice(0);
        res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ say }));
      });
    },
  };
}

export default defineConfig({
  root: "src/renderer",
  base: "./",
  plugins: [react(), tailwindcss(), demoBackend()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { outDir: "../../dist/renderer", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 2000 },
  server: { fs: { allow: [fileURLToPath(new URL(".", import.meta.url))] }, host: "127.0.0.1", port: 5173, strictPort: true },
});
