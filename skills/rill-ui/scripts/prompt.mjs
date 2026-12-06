#!/usr/bin/env node
import { generatePrompt } from "./engine.mjs";
import { loadLibrary } from "./load-library.mjs";
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: node prompt.mjs [manifest.json]");
  process.exit(0);
}
if (args.length > 1 || args[0]?.startsWith("--")) {
  console.error("Usage: node prompt.mjs [manifest.json]");
  process.exit(2);
}
try {
  console.log(generatePrompt(loadLibrary(args[0])));
} catch (error) {
  console.error(JSON.stringify({ status: "blocked", error: error.message }));
  process.exitCode = 2;
}
