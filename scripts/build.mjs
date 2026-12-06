import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
const r = spawnSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"],
  { stdio: "inherit" },
);
if (r.status !== 0) process.exit(r.status ?? 1);
const { transform } = await import("esbuild");
const { readFileSync, writeFileSync } = await import("node:fs");
writeFileSync(
  "dist/style.css",
  (
    await transform(readFileSync("src/style.css", "utf8"), {
      loader: "css",
      minify: true,
    })
  ).code,
);
mkdirSync("skills/rill-ui/references", { recursive: true });
copyFileSync("docs/protocol.md", "skills/rill-ui/references/protocol.md");
copyFileSync("dist/index.js", "skills/rill-ui/scripts/engine.mjs");
