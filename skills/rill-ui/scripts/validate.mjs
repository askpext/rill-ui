#!/usr/bin/env node
import { createReadStream } from "node:fs";
import { StreamEngine } from "./engine.mjs";
import { loadLibrary } from "./load-library.mjs";
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "Usage: node validate.mjs <file.ndjson | -> [--library manifest.json] [--snapshot]",
  );
  process.exit(0);
}
let snapshot = false,
  libraryPath;
const paths = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--snapshot") snapshot = true;
  else if (
    args[i] === "--library" &&
    args[i + 1] &&
    !args[i + 1].startsWith("--")
  )
    libraryPath = args[++i];
  else paths.push(args[i]);
}
if (paths.length !== 1 || paths[0].startsWith("--")) {
  console.error(
    "Usage: node validate.mjs <file.ndjson | -> [--library manifest.json] [--snapshot]",
  );
  process.exit(2);
}
let engine;
const errors = [];
let changes = 0;
try {
  engine = new StreamEngine(loadLibrary(libraryPath));
  for await (const chunk of paths[0] === "-"
    ? process.stdin
    : createReadStream(paths[0])) {
    const b = engine.push(chunk);
    changes += b.changes.length;
    errors.push(...b.errors);
    if (b.errors.some((e) => e.code === "STREAM_LIMIT")) break;
  }
  const b = engine.finish();
  changes += b.changes.length;
  errors.push(...b.errors);
  const nodes = engine.snapshot();
  console.log(
    JSON.stringify(
      {
        status: errors.length ? "invalid" : "valid",
        changes,
        nodes: nodes.length,
        errors,
        ...(snapshot ? { snapshot: nodes } : {}),
      },
      null,
      2,
    ),
  );
  process.exitCode = errors.length ? 1 : 0;
} catch (e) {
  console.error(JSON.stringify({ status: "blocked", error: e.message }));
  process.exitCode = 2;
} finally {
  engine?.dispose();
}
