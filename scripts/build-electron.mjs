// Bundles the desktop shell. Electron's own modules stay external; Rizzy's code is bundled into one file.
import { build } from "esbuild";

await build({
  entryPoints: { main: "electron/main.ts" },
  outdir: "dist/electron",
  bundle: true, platform: "node", format: "esm", target: "node22",
  external: ["electron"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  outExtension: { ".js": ".js" },
  logLevel: "info",
});
await build({
  entryPoints: { preload: "electron/preload.cts" },
  outdir: "dist/electron",
  bundle: true, platform: "node", format: "cjs", target: "node22",
  external: ["electron"],
  outExtension: { ".js": ".cjs" },
  logLevel: "info",
});
