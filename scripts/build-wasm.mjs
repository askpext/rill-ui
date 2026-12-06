import { spawnSync } from "node:child_process";
import { mkdirSync, copyFileSync } from "node:fs";
const r = spawnSync(
  "cargo",
  [
    "build",
    "--manifest-path",
    "engine/Cargo.toml",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
    "--locked",
  ],
  { stdio: "inherit", env: { ...process.env, CARGO_BUILD_JOBS: "1" } },
);
if (r.error) throw r.error;
if (r.status !== 0) process.exit(r.status ?? 1);
mkdirSync("dist", { recursive: true });
copyFileSync(
  "engine/target/wasm32-unknown-unknown/release/rill_engine.wasm",
  "dist/engine.wasm",
);
